/*
 * app.js — progressive enhancement only.
 *
 * Every form on this site posts, and every WhatsApp link works, with this file absent or
 * blocked. Nothing here is load-bearing. It adds four things:
 *
 *   1. Source attribution that survives navigation (sessionStorage).
 *   2. A "use my current location" button on the roadside form.
 *   3. A WhatsApp link under each form that carries whatever has already been typed.
 *   4. Inline format validation, and getting the sticky bar out of the way of the submit
 *      button.
 *
 * This file never contains the WhatsApp number or a WhatsApp URL. It rewrites the `text`
 * parameter of links PHP has already built, so the number stays in config.php alone
 * (build prompt §1.3, gate 3).
 */
(function () {
  "use strict";

  var KEY = "mc_src";

  // ---------------------------------------------------------------- source

  function currentSrc() {
    var fromUrl = new URLSearchParams(location.search).get("src");
    if (fromUrl) {
      var clean = fromUrl.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64);
      if (clean) {
        try { sessionStorage.setItem(KEY, clean); } catch (e) { /* private mode */ }
        return clean;
      }
    }
    try {
      var stored = sessionStorage.getItem(KEY);
      if (stored) return stored;
    } catch (e) { /* private mode */ }

    // Fall back to whatever PHP wrote into the hidden field: the page-level marker.
    var field = document.getElementById("f-source");
    return field && field.value ? field.value : "direct";
  }

  var SRC = currentSrc();

  var sourceField = document.getElementById("f-source");
  if (sourceField) sourceField.value = SRC;

  /*
   * Mirror config.php's mc_ref_token(): "web-<TAG>-<src>". The tag comes from the
   * page, rendered into a data attribute by PHP so the two implementations cannot
   * drift. One ref per message — classify.ts refFromText() takes the first match.
   */
  var TAG = (document.body.getAttribute("data-campaign-tag") || "").trim();

  function refToken(src) {
    var slug = String(src).replace(/[^A-Za-z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .replace(/^web-/i, "");
    var token = "web";
    if (TAG) token += "-" + TAG;
    if (slug && slug !== "direct") token += "-" + slug;
    return token;
  }

  function withRef(base) {
    return base + " [ref: " + refToken(SRC) + "]";
  }

  /** Replace only the `text` parameter of a link PHP already built. */
  function setWaText(anchor, message) {
    try {
      var url = new URL(anchor.href, location.href);
      url.searchParams.set("text", message);
      anchor.href = url.toString();
    } catch (e) { /* leave the server-rendered href alone */ }
  }

  // Re-stamp every WhatsApp opener with the resolved source (a ?src= campaign link wins
  // over the page marker PHP rendered).
  Array.prototype.forEach.call(
    document.querySelectorAll("[data-wa-opener]"),
    function (a) {
      var base = a.getAttribute("data-wa-base");
      if (!base) {
        try {
          base = new URL(a.href, location.href).searchParams.get("text") || "";
          base = base.replace(/\s*\[ref:[^\]]*\]\s*$/, "");
        } catch (e) { return; }
      }
      setWaText(a, withRef(base));
    }
  );

  // ---------------------------------------------------------------- geolocation

  var geoBtn = document.querySelector("[data-geo]");
  if (geoBtn && navigator.geolocation) {
    geoBtn.hidden = false;
    geoBtn.addEventListener("click", function () {
      var msg = document.querySelector("[data-geo-msg]");
      var coords = document.getElementById("f-coords");
      geoBtn.disabled = true;
      if (msg) msg.textContent = "Finding your location…";

      navigator.geolocation.getCurrentPosition(
        function (pos) {
          var lat = pos.coords.latitude.toFixed(5);
          var lon = pos.coords.longitude.toFixed(5);
          if (coords) coords.value = lat + "," + lon;

          // Fill the visible field too when it is empty. "Where you are" is required,
          // so without this a driver who taps the button still cannot submit until
          // they type an address — the exact friction this button exists to remove.
          // A road name is more useful to a provider, so we still ask for one.
          var loc = document.getElementById("f-location");
          if (loc && !loc.value.trim()) {
            loc.value = lat + ", " + lon;
          }
          if (msg) {
            msg.textContent = "Location added. A road name or landmark helps the provider find you.";
          }
          geoBtn.disabled = false;
        },
        function () {
          if (msg) {
            msg.textContent = "Couldn't get your location — please type where you are instead.";
          }
          geoBtn.disabled = false;
        },
        { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 }
      );
    });
  }

  // ---------------------------------------------------------------- forms

  var form = document.querySelector("form.lead");
  if (!form) return;

  function labelFor(field) {
    var el = form.querySelector('label[for="' + field.id + '"]');
    if (!el) return field.name;
    return el.textContent.replace(/\*|\(optional\)/g, "").trim();
  }

  function readable(field) {
    if (field.type === "radio") {
      var picked = form.querySelector('input[name="' + field.name + '"]:checked');
      return picked ? picked.value : "";
    }
    return (field.value || "").trim();
  }

  /** Build the "these details" WhatsApp message from whatever has been typed so far. */
  function buildMessage(base) {
    var parts = [];
    var seen = {};
    Array.prototype.forEach.call(form.elements, function (field) {
      if (!field.name || field.type === "hidden" || field.type === "submit") return;
      if (field.name === "company_url" || field.name === "type" || field.type === "file") return;
      if (seen[field.name]) return;
      var value = readable(field);
      if (!value) return;
      seen[field.name] = true;
      var label = field.type === "radio"
        ? (form.querySelector('fieldset legend') && field.closest("fieldset")
            ? field.closest("fieldset").querySelector("legend").textContent.replace("*", "").trim()
            : field.name)
        : labelFor(field);
      parts.push(label + ": " + value);
    });
    return parts.length ? base + " Details — " + parts.join(", ") : base;
  }

  var buildLink = form.querySelector("[data-wa-build]");
  if (buildLink) {
    var base = buildLink.getAttribute("data-wa-base") || "";
    var refresh = function () { setWaText(buildLink, withRef(buildMessage(base))); };
    refresh();
    form.addEventListener("input", refresh);
    form.addEventListener("change", refresh);
  }

  // --- format validation. Server-side is authoritative; this only saves a round trip. ---

  function showError(field, message) {
    clearError(field);
    field.setAttribute("aria-invalid", "true");
    var note = document.createElement("span");
    note.className = "err";
    note.id = field.id + "-err";
    note.textContent = message;
    field.setAttribute("aria-describedby",
      ((field.getAttribute("aria-describedby") || "") + " " + note.id).trim());
    field.parentNode.appendChild(note);
  }

  function clearError(field) {
    field.removeAttribute("aria-invalid");
    var old = document.getElementById(field.id + "-err");
    if (old) old.parentNode.removeChild(old);
    var described = field.getAttribute("aria-describedby");
    if (described) {
      var kept = described.split(/\s+/).filter(function (id) { return id !== field.id + "-err"; });
      if (kept.length) field.setAttribute("aria-describedby", kept.join(" "));
      else field.removeAttribute("aria-describedby");
    }
  }

  function digits(value) { return (value || "").replace(/\D/g, ""); }

  form.addEventListener("submit", function (event) {
    var firstBad = null;

    Array.prototype.forEach.call(form.querySelectorAll("[required]"), function (field) {
      clearError(field);
      if (!readable(field)) {
        showError(field, "Please fill this in.");
        if (!firstBad) firstBad = field;
      }
    });

    var phone = form.querySelector('input[name="whatsapp"]');
    if (phone && readable(phone)) {
      var n = digits(phone.value).length;
      if (n < 7 || n > 15) {
        showError(phone, "Please check the number — that doesn't look complete.");
        if (!firstBad) firstBad = phone;
      }
    }

    var photo = form.querySelector('input[name="photo"]');
    if (photo && photo.files && photo.files[0] && photo.files[0].size > 5 * 1024 * 1024) {
      showError(photo, "That photo is over 5MB. Please send a smaller one.");
      if (!firstBad) firstBad = photo;
    }

    if (firstBad) {
      event.preventDefault();
      firstBad.focus();
      firstBad.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }

    var button = form.querySelector('button[type="submit"]');
    if (button) {
      button.disabled = true;
      button.textContent = "Sending…";
      // If the browser blocks navigation for any reason, give the button back.
      setTimeout(function () {
        button.disabled = false;
        button.textContent = "Send this request";
      }, 8000);
    }
  });

  form.addEventListener("input", function (event) {
    if (event.target.getAttribute("aria-invalid")) clearError(event.target);
  });

  // --- keep the sticky bar off the submit button on short viewports ---
  var bar = document.querySelector(".mbar");
  var submit = form.querySelector('button[type="submit"]');
  if (bar && submit && "IntersectionObserver" in window) {
    new IntersectionObserver(function (entries) {
      bar.style.transform = entries[0].isIntersecting ? "translateY(110%)" : "";
    }, { rootMargin: "0px 0px -80px 0px" }).observe(submit);
  }
})();
