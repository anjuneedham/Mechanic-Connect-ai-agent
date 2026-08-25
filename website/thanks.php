<?php
/**
 * thanks.php — post-submit confirmation, one per lead type via ?type=.
 *
 * Shows what was received, what happens next, a "Continue on WhatsApp" button pre-filled with
 * the details they just submitted, and the app download relevant to their type (§3.2).
 *
 * The submitted summary travels in the session, not the query string: it contains a phone
 * number and a location, neither of which belongs in a URL, a browser history entry or a
 * referrer header. A direct visit with no session still renders correctly, just without the
 * personalised recap.
 */
declare(strict_types=1);
require __DIR__ . "/config.php";
require __DIR__ . "/partials/fillme.php";

if (session_status() === PHP_SESSION_NONE) {
    session_start();
}

$mc_types = ["roadside", "inspection", "parts", "provider"];
$mc_type  = $_GET["type"] ?? "";
$mc_type  = in_array($mc_type, $mc_types, true) ? $mc_type : "roadside";

// One-shot: read the recap, then clear it so a refresh doesn't replay someone's details.
$mc_last = $_SESSION["mc_last"] ?? null;
unset($_SESSION["mc_last"]);
if (!is_array($mc_last) || ($mc_last["type"] ?? "") !== $mc_type) {
    $mc_last = null;
}

$mc_copy = [
    "roadside" => [
        "h" => "Your roadside enquiry is in.",
        "p" => "We're looking for a provider who covers where you are and handles what's "
            . "happened. Keep your phone close - we come back to you on WhatsApp.",
        "hedge" => "We'll confirm by WhatsApp as soon as a provider is available. Availability "
            . "depends on your location and the time of day.",
        "wa" => "Hi Mechanic Connect, I just sent a roadside enquiry from the website.",
        "app" => "customer",
    ],
    "inspection" => [
        "h" => "Your inspection request is in.",
        "p" => "We'll come back to you on WhatsApp to agree a date and time with "
            . MC_WORKSHOP . " and confirm the booking.",
        "hedge" => "Your booking is confirmed by WhatsApp - this form starts the request.",
        "wa" => "Hi Mechanic Connect, I just requested the " . MC_INSPECTION_PRICE
            . " 15-Point Vehicle Inspection from the website.",
        "app" => "customer",
    ],
    "parts" => [
        "h" => "Your parts request is in.",
        "p" => "We'll check the details identify the part correctly and look for it through "
            . "the suppliers we work with.",
        "hedge" => "We help you find the part. Availability, price and delivery are confirmed "
            . "before you pay anything.",
        "wa" => "Hi Mechanic Connect, I just sent a parts request from the website.",
        "app" => "customer",
    ],
    "provider" => [
        "h" => "Your application is in.",
        "p" => "Someone on the Mechanic Connect team reads every application and comes back to "
            . "you about the next step.",
        "hedge" => "Applications are reviewed by a person. We'll be in touch about next steps.",
        "wa" => "Hi Mechanic Connect, I just applied to join as a mechanic or garage from the website.",
        "app" => "garage",
    ],
][$mc_type];

$GLOBALS["mc_page_src"] = "web-thanks-" . $mc_type;
// Inherit the campaign tag of the lead type just submitted, so a "Continue on
// WhatsApp" tap lands in the same campaign bucket as the form did.
$GLOBALS["mc_page_tag"] = ["roadside" => "RA", "inspection" => "INS",
    "parts" => "PART", "provider" => "MEC"][$mc_type];
$mc_page  = "thanks";
$mc_title = "Request received | " . MC_BUSINESS;
$mc_desc  = "Your request has reached Mechanic Connect Jamaica. We confirm every request by WhatsApp.";

// The recap makes the WhatsApp opener carry what they already typed, so they never repeat it.
$mc_wa_msg = $mc_copy["wa"];
if ($mc_last !== null && ($mc_last["summary"] ?? "") !== "") {
    $mc_wa_msg .= " Details: " . $mc_last["summary"];
}

require __DIR__ . "/partials/head.php";
require __DIR__ . "/partials/header.php";
?>

<section class="lead-hd lead-hd--done">
  <div class="wrap wrap--narrow">
    <p class="eyebrow">Request received</p>
    <h1 class="lead-hd__h"><?= e($mc_copy["h"]) ?></h1>
    <p class="lead-hd__p"><?= e($mc_copy["p"]) ?></p>
  </div>
</section>

<section class="lead-body">
  <div class="wrap wrap--narrow">

    <?php if ($mc_last !== null): ?>
    <div class="card">
      <h2 class="card__h">What we received</h2>
      <dl class="recap">
        <?php foreach (($mc_last["fields"] ?? []) as $label => $value): ?>
          <dt><?= e($label) ?></dt><dd><?= e($value) ?></dd>
        <?php endforeach; ?>
      </dl>
    </div>
    <?php endif; ?>

    <div class="notice notice--key">
      <h2 class="notice__h">What happens next</h2>
      <p class="hedge hedge--strong"><?= e($mc_copy["hedge"]) ?></p>
      <p>
        <a class="btn btn--wa btn--block btn--lg" rel="noopener"
           href="<?= e(mc_wa($mc_wa_msg)) ?>">Continue on WhatsApp</a>
      </p>
    </div>

    <div class="card">
      <?php if ($mc_copy["app"] === "customer"): ?>
        <h2 class="card__h">Get the Customer App</h2>
        <p class="card__p">
          Requesting, tracking and quotations all run through the Mechanic Connect Customer App.
        </p>
        <p><a class="lnk" href="<?= e(mc_url("/apps#customer")) ?>">Get the Customer App &rarr;</a></p>
      <?php else: ?>
        <h2 class="card__h">Get the Garage App</h2>
        <p class="card__p">
          Job opportunities and quoting run through the Mechanic Connect Garage App.
        </p>
        <p><a class="lnk" href="<?= e(mc_url("/apps#garage")) ?>">Get the Garage App &rarr;</a></p>
      <?php endif; ?>
    </div>

    <p class="related"><a class="lnk" href="<?= e(mc_url("/")) ?>">&larr; Back to the homepage</a></p>
  </div>
</section>

<?php require __DIR__ . "/partials/footer.php"; ?>
