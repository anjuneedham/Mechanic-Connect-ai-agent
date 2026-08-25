<?php
/**
 * form.php — the four lead forms (build prompt §3).
 *
 * One renderer, four field sets, taken verbatim from §3.1 / brief §9. Do not add fields:
 * every added field costs completions.
 *
 * Everything here works with JavaScript disabled. app.js only enhances: it fills the hidden
 * source field, offers "use my location", and rewrites the "Rather send this on WhatsApp?"
 * link from what has already been typed. Without JS the form still posts and that link still
 * opens a sensible pre-filled WhatsApp message.
 */
declare(strict_types=1);

/** Jamaica's fourteen parishes. Asking where someone is; not a claim about where we serve. */
function mc_parishes(): array
{
    return ["Kingston", "St Andrew", "St Thomas", "Portland", "St Mary", "St Ann", "Trelawny",
        "St James", "Hanover", "Westmoreland", "St Elizabeth", "Manchester", "Clarendon",
        "St Catherine"];
}

/** The §4 hedging sentence for each lead type, used verbatim. */
function mc_hedge(string $type): string
{
    return [
        "roadside"   => "We'll confirm by WhatsApp as soon as a provider is available. "
            . "Availability depends on your location and the time of day.",
        "inspection" => "Your booking is confirmed by WhatsApp \u{2014} this form starts the request.",
        "parts"      => "We help you find the part. Availability, price and delivery are "
            . "confirmed before you pay anything.",
        "provider"   => "Applications are reviewed by a person. We'll be in touch about next steps.",
    ][$type] ?? "";
}

/** The pre-filled WhatsApp opener for each lead type. */
function mc_wa_opener(string $type): string
{
    return [
        "roadside"   => "Hi Mechanic Connect, I need Roadside Assistance.",
        "inspection" => "Hi Mechanic Connect, I'd like to request the "
            . MC_INSPECTION_PRICE . " 15-Point Vehicle Inspection.",
        "parts"      => "Hi Mechanic Connect, I need to request a car part.",
        "provider"   => "Hi Mechanic Connect, I'd like to join as a mechanic or garage.",
    ][$type] ?? "Hi Mechanic Connect, I need help with my vehicle.";
}

function mc_text(string $name, string $label, array $o = []): void
{
    $id   = "f-" . $name;
    $type = $o["type"] ?? "text";
    $req  = !empty($o["required"]);
    echo '<p class="fld">';
    echo '<label for="' . e($id) . '">' . e($label);
    echo $req ? ' <span class="req" aria-hidden="true">*</span>' : ' <span class="opt">(optional)</span>';
    echo '</label>';
    if (!empty($o["hint"])) {
        echo '<span class="hint" id="' . e($id) . '-h">' . e($o["hint"]) . '</span>';
    }
    echo '<input id="' . e($id) . '" name="' . e($name) . '" type="' . e($type) . '"';
    echo ' autocomplete="' . e($o["autocomplete"] ?? "on") . '"';
    if (!empty($o["inputmode"])) {
        echo ' inputmode="' . e($o["inputmode"]) . '"';
    }
    if (!empty($o["placeholder"])) {
        echo ' placeholder="' . e($o["placeholder"]) . '"';
    }
    if (!empty($o["hint"])) {
        echo ' aria-describedby="' . e($id) . '-h"';
    }
    if (!empty($o["min"])) {
        echo ' min="' . e($o["min"]) . '"';
    }
    echo ' maxlength="' . (int) ($o["maxlength"] ?? 120) . '"';
    echo $req ? " required" : "";
    echo '></p>';
}

function mc_textarea(string $name, string $label, bool $required, string $hint = ""): void
{
    $id = "f-" . $name;
    echo '<p class="fld"><label for="' . e($id) . '">' . e($label);
    echo $required ? ' <span class="req" aria-hidden="true">*</span>' : ' <span class="opt">(optional)</span>';
    echo '</label>';
    if ($hint !== "") {
        echo '<span class="hint" id="' . e($id) . '-h">' . e($hint) . '</span>';
    }
    echo '<textarea id="' . e($id) . '" name="' . e($name) . '" rows="3" maxlength="800"';
    echo $hint !== "" ? ' aria-describedby="' . e($id) . '-h"' : "";
    echo $required ? " required" : "";
    echo '></textarea></p>';
}

function mc_select(string $name, string $label, array $opts, bool $required): void
{
    $id = "f-" . $name;
    echo '<p class="fld"><label for="' . e($id) . '">' . e($label);
    echo $required ? ' <span class="req" aria-hidden="true">*</span>' : ' <span class="opt">(optional)</span>';
    echo '</label><select id="' . e($id) . '" name="' . e($name) . '"' . ($required ? " required" : "") . '>';
    echo '<option value="">Choose one</option>';
    foreach ($opts as $opt) {
        echo '<option value="' . e($opt) . '">' . e($opt) . '</option>';
    }
    echo '</select></p>';
}

/** Radio group rendered as large tap-target chips. Works without JS. */
function mc_chips(string $name, string $legend, array $opts, bool $required): void
{
    echo '<fieldset class="chips"><legend>' . e($legend);
    echo $required ? ' <span class="req" aria-hidden="true">*</span>' : "";
    echo '</legend><div class="chips__row">';
    foreach ($opts as $i => $opt) {
        $id = "c-" . $name . "-" . $i;
        echo '<input class="chips__i" type="radio" id="' . e($id) . '" name="' . e($name) . '"';
        echo ' value="' . e($opt) . '"' . ($required && $i === 0 ? "" : "") . '>';
        echo '<label class="chips__l" for="' . e($id) . '">' . e($opt) . '</label>';
    }
    echo '</div></fieldset>';
}

/**
 * Render one lead form.
 *
 * $type is one of roadside | inspection | parts | provider and must match the page marker
 * in $GLOBALS['mc_page_src'] so attribution matches between the form and the WhatsApp link.
 */
function mc_form(string $type): void
{
    $src      = mc_src();
    $multipart = $type === "parts";
    ?>
    <div class="formwrap">

      <div class="wafirst">
        <p class="wafirst__t"><strong>Prefer WhatsApp?</strong> Send it there instead.</p>
        <a class="btn btn--wa btn--block" rel="noopener" data-wa-opener
           href="<?= e(mc_wa(mc_wa_opener($type), $src)) ?>">
          Continue on WhatsApp
        </a>
        <p class="wafirst__or"><span>or fill in the form</span></p>
      </div>

      <form class="lead" id="lead-<?= e($type) ?>" action="/submit.php" method="post"
            <?= $multipart ? 'enctype="multipart/form-data"' : "" ?> novalidate>

        <input type="hidden" name="type" value="<?= e($type) ?>">
        <input type="hidden" name="source" id="f-source" value="<?= e($src) ?>">

        <?php // Honeypot (§3.2). Hidden via CSS; a filled value is rejected server-side. ?>
        <div class="hp" aria-hidden="true">
          <label for="f-company_url">Company website</label>
          <input id="f-company_url" name="company_url" type="text" tabindex="-1" autocomplete="off">
        </div>

        <?php if ($type === "roadside"): ?>
          <?php
            mc_text("name", "Your name", ["required" => true, "autocomplete" => "name"]);
            mc_text("whatsapp", "WhatsApp number", ["required" => true, "type" => "tel",
                "inputmode" => "tel", "autocomplete" => "tel", "hint" => "So we can reach you."]);
          ?>
          <p class="fld">
            <label for="f-location">Where you are <span class="req" aria-hidden="true">*</span></label>
            <span class="hint" id="f-location-h">A road name, landmark or town is enough.</span>
            <input id="f-location" name="location" type="text" maxlength="200"
                   aria-describedby="f-location-h" autocomplete="off" required>
            <button class="btn btn--ghost btn--sm geo" type="button" data-geo hidden>
              Use my current location
            </button>
            <span class="geo__msg" data-geo-msg role="status"></span>
          </p>
          <input type="hidden" name="coords" id="f-coords" value="">
          <?php
            mc_chips("problem", "What's wrong", ["Battery", "Flat tyre", "Won't start",
                "Broke down", "Out of fuel", "Other"], true);
            mc_text("vehicle", "Vehicle make & model", ["required" => true,
                "placeholder" => "e.g. Toyota Fielder", "hint" => "Year too, if you know it."]);
          ?>

        <?php elseif ($type === "inspection"): ?>
          <?php
            mc_text("name", "Your name", ["required" => true, "autocomplete" => "name"]);
            mc_text("whatsapp", "WhatsApp number", ["required" => true, "type" => "tel",
                "inputmode" => "tel", "autocomplete" => "tel"]);
            mc_text("vehicle", "Vehicle year, make and model", ["required" => true,
                "placeholder" => "e.g. 2012 Toyota Axio"]);
            mc_text("date", "Preferred date", ["required" => true, "type" => "date",
                "autocomplete" => "off", "min" => date("Y-m-d")]);
            mc_chips("time", "Preferred time", ["Morning", "Afternoon"], true);
            mc_textarea("notes", "What's prompting the check", false,
                "A sound, a warning light, a pre-purchase check \u{2014} anything you've noticed.");
          ?>

        <?php elseif ($type === "parts"): ?>
          <?php
            mc_text("name", "Your name", ["required" => true, "autocomplete" => "name"]);
            mc_text("whatsapp", "WhatsApp number", ["required" => true, "type" => "tel",
                "inputmode" => "tel", "autocomplete" => "tel"]);
            mc_text("vehicle", "Vehicle year, make and model", ["required" => true,
                "placeholder" => "e.g. 2015 Nissan AD Wagon"]);
            mc_text("vin", "Chassis / VIN", ["required" => false, "maxlength" => 40,
                "autocomplete" => "off",
                "hint" => "This is what stops the wrong part being sent. It's on the vehicle information plate."]);
            mc_textarea("part", "Part required", true, "Describe it however you can \u{2014} a name or a description is fine.");
            mc_select("parish", "Parish", mc_parishes(), true);
          ?>
          <p class="fld">
            <label for="f-photo">Photo of the old part or the information plate <span class="opt">(optional)</span></label>
            <span class="hint" id="f-photo-h">JPG, PNG or WebP, up to 5MB. A photo often identifies the part faster than a description.</span>
            <input id="f-photo" name="photo" type="file" accept="image/jpeg,image/png,image/webp"
                   aria-describedby="f-photo-h">
          </p>

        <?php else: ?>
          <?php
            mc_text("name", "Your name", ["required" => true, "autocomplete" => "name"]);
            mc_text("whatsapp", "WhatsApp number", ["required" => true, "type" => "tel",
                "inputmode" => "tel", "autocomplete" => "tel"]);
            mc_select("parish", "Parish", mc_parishes(), true);
            mc_select("role", "I am a", ["Mechanic", "Mobile mechanic", "Garage owner",
                "Roadside agent", "Tow operator", "Interested in apprenticeship"], true);
            mc_text("experience", "Years of experience", ["required" => false,
                "inputmode" => "numeric", "maxlength" => 20, "autocomplete" => "off",
                "placeholder" => "e.g. 6"]);
            mc_textarea("expertise", "Areas of expertise", false,
                "e.g. diagnostics, brakes, electrical, transmissions.");
            mc_chips("mobile", "Available for mobile or roadside work?", ["Yes", "No", "Sometimes"], false);
            mc_text("garage_location", "Garage location", ["required" => false, "maxlength" => 200,
                "autocomplete" => "off", "hint" => "Only if you own or work from a garage."]);
          ?>
        <?php endif; ?>

        <p class="hedge"><?= e(mc_hedge($type)) ?></p>

        <button class="btn btn--primary btn--block" type="submit">Send this request</button>

        <p class="alt">
          Rather send this on WhatsApp?
          <a rel="noopener" data-wa-build data-wa-base="<?= e(mc_wa_opener($type)) ?>"
             data-wa-src="<?= e($src) ?>"
             href="<?= e(mc_wa(mc_wa_opener($type), $src)) ?>">Open WhatsApp with these details</a>
        </p>
      </form>
    </div>
    <?php
}
