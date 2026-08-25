<?php
/**
 * roadside.php — Get Roadside Help. Single job: start an urgent roadside enquiry.
 *
 * Three things here are not optional (build prompt §2.2):
 *   1. The emergency line comes first, above everything including the form.
 *   2. The form is stripped to the minimum viable set. A stranded driver will not complete
 *      nine fields.
 *   3. The primary action is WhatsApp, not the form. The form is the fallback for people who
 *      won't open WhatsApp.
 *
 * Contrast target on this page is 7:1, not 4.5:1. Someone is reading it on a cracked screen
 * at the side of the road at night.
 */
declare(strict_types=1);
require __DIR__ . "/config.php";
require __DIR__ . "/partials/fillme.php";
require __DIR__ . "/partials/form.php";

$GLOBALS["mc_page_src"] = "web-roadside";
$GLOBALS["mc_page_tag"] = "RA";  // KB §19 campaign tag
$mc_page  = "roadside";
$mc_title = "Roadside assistance enquiry in Jamaica | " . MC_BUSINESS;
$mc_desc  = "Stranded, flat tyre, dead battery or the car won't start? Start a roadside "
    . "assistance enquiry with Mechanic Connect Jamaica on WhatsApp or in one short form.";
$mc_jsonld = [[
    "@type" => "Service",
    "name" => "Roadside Assistance enquiry",
    "serviceType" => "Roadside assistance",
    "provider" => ["@id" => MC_DOMAIN . "/#business"],
    "description" => "Battery and jump-start assistance, flat tyre assistance, minor roadside "
        . "mechanical problems, emergency fuel assistance, breakdown assistance and "
        . "towing/recovery coordination where available.",
]];

require __DIR__ . "/partials/head.php";
require __DIR__ . "/partials/header.php";
?>

<section class="emerg" role="alert">
  <div class="wrap wrap--narrow">
    <p class="emerg__h">If anyone is injured or in danger, call the emergency services first.</p>
    <p class="emerg__p">
      An accident with injuries, fire, smoke or a medical emergency goes to the emergency
      services before it comes to us.
    </p>
    <?php if (mc_filled(MC_EMERGENCY_LINE)): ?>
      <p class="emerg__nums"><?= e(MC_EMERGENCY_LINE) ?></p>
    <?php else: ?>
      <?php mc_fillme("Emergency numbers",
          "Confirm in writing the exact emergency numbers to publish here (police, fire, ambulance). "
          . "Publishing an unverified emergency number is the single most dangerous thing this site could do."); ?>
    <?php endif; ?>
  </div>
</section>

<section class="lead-hd">
  <div class="wrap wrap--narrow">
    <h1 class="lead-hd__h">Stuck on the road?</h1>
    <p class="lead-hd__p">
      Send us where you are and what happened. We start looking for an available provider near
      you straight away and come back to you on WhatsApp. Battery, flat tyre, won't start,
      broke down, out of fuel, or a tow &mdash; tell us which and we'll take it from there.
    </p>
  </div>
</section>

<section class="lead-body">
  <div class="wrap wrap--narrow">
    <?php mc_form("roadside"); ?>

    <div class="cols">
      <div class="card">
        <h2 class="card__h">What we need from you</h2>
        <ul class="ticks">
          <li>Your name and a WhatsApp number</li>
          <li>Where you are &mdash; a road name or landmark is enough</li>
          <li>What happened</li>
          <li>The make and model of the vehicle</li>
        </ul>
        <p class="card__p">That's it. Four things, under a minute.</p>
      </div>

      <div class="card">
        <h2 class="card__h">What happens after you send it</h2>
        <ol class="steps">
          <li>Your enquiry reaches our team as soon as you send it.</li>
          <li>We look for a provider who covers your location and handles that problem.</li>
          <li>We come back to you on WhatsApp with what we've found and what it involves.</li>
        </ol>
        <p class="hedge hedge--strong">
          We'll confirm by WhatsApp as soon as a provider is available. Availability depends on
          your location and the time of day.
        </p>
        <p class="card__p card__p--muted">
          Roadside operating hours:
          <?php mc_value(MC_ROADSIDE_HOURS, "Roadside hours",
              "The hours roadside enquiries are actually answered, confirmed in writing."); ?>
          <br>Areas covered:
          <?php mc_value(MC_ROADSIDE_COVERAGE, "Roadside coverage",
              "Which parishes are actually served today, in writing."); ?>
        </p>
      </div>
    </div>

    <p class="related">
      Not stranded, but something isn't right with the vehicle?
      <a class="lnk" href="<?= e(mc_url("/inspection")) ?>">Get it checked for <?= e(MC_INSPECTION_PRICE) ?> &rarr;</a>
    </p>
  </div>
</section>

<?php require __DIR__ . "/partials/footer.php"; ?>
