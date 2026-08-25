<?php
/**
 * inspection.php — 15-Point Vehicle Inspection. Single job: request an inspection booking.
 *
 * Two things carry the most commercial weight on this page:
 *   - The conversion pathway from brief §3, written as a visitor-facing sequence.
 *   - The sentence stating that the price covers the inspection and report ONLY, and that
 *     repair work is quoted separately and approved before it starts. That single sentence
 *     prevents the most expensive misunderstanding in the whole campaign (build prompt §2.2).
 *
 * The individual 15 points are NOT listed. The knowledge base is explicit: the official list
 * must be approved by OH-PEL management before it is published anywhere, and inspection
 * points must never be invented. Until then it is an amber box.
 */
declare(strict_types=1);
require __DIR__ . "/config.php";
require __DIR__ . "/partials/fillme.php";
require __DIR__ . "/partials/form.php";

$GLOBALS["mc_page_src"] = "web-inspection";
$GLOBALS["mc_page_tag"] = "INS";  // KB §19 campaign tag
$mc_page  = "inspection";
$mc_title = "15-Point Vehicle Inspection " . MC_INSPECTION_PRICE . " in Jamaica | " . MC_BUSINESS;
$mc_desc  = "Don't guess what's wrong with your vehicle. Request the 15-point vehicle "
    . "inspection with " . MC_WORKSHOP . " for " . MC_INSPECTION_PRICE
    . ". You get a findings report and a quotation before any work starts.";
$mc_jsonld = [[
    "@type" => "Service",
    "name" => "15-Point Vehicle Inspection",
    "serviceType" => "Vehicle inspection",
    "provider" => ["@id" => MC_DOMAIN . "/#business"],
    "description" => "A 15-point vehicle inspection carried out by " . MC_WORKSHOP
        . ", booked through Mechanic Connect. Covers the inspection and a findings report.",
    "offers" => ["@type" => "Offer", "price" => "1500", "priceCurrency" => "JMD",
        "description" => "Promotional price for the 15-Point Vehicle Inspection booked "
            . "through Mechanic Connect."],
]];

require __DIR__ . "/partials/head.php";
require __DIR__ . "/partials/header.php";
?>

<section class="lead-hd lead-hd--offer">
  <div class="wrap wrap--narrow">
    <p class="eyebrow">Promotional price &mdash; booked through Mechanic Connect</p>
    <h1 class="lead-hd__h">Don't guess what's wrong with your vehicle. Get it checked.</h1>
    <p class="price"><span class="price__v"><?= e(MC_INSPECTION_PRICE) ?></span>
      <span class="price__u">15-Point Vehicle Inspection with <?= e(MC_WORKSHOP) ?></span></p>
    <p class="lead-hd__p">
      A strange sound, a warning light, a car you're thinking of buying, or just a vehicle you
      haven't had looked at in a while. The inspection tells you what condition it's actually in
      and what needs attention &mdash; in writing, before you spend anything on repairs.
    </p>
    <p class="offer-ends">
      Offer period:
      <?php mc_value(MC_INSPECTION_ENDS, "Inspection offer end date",
          "The date the promotional price ends, or the word 'ongoing' if it does not."); ?>
    </p>
  </div>
</section>

<section class="lead-body">
  <div class="wrap wrap--narrow">

    <div class="notice notice--key">
      <h2 class="notice__h">What the <?= e(MC_INSPECTION_PRICE) ?> covers</h2>
      <p>
        The <?= e(MC_INSPECTION_PRICE) ?> covers the 15-point inspection and the findings report.
        <strong>It does not include any repair work.</strong> If the inspection finds something
        that needs fixing, you get a separate quotation for that work, and nothing is carried out
        until you approve it.
      </p>
    </div>

    <?php mc_form("inspection"); ?>

    <h2 class="sec__h">What happens, step by step</h2>
    <ol class="path">
      <li><strong>Inspection</strong><span>OH-PEL AUTO checks the vehicle over 15 points.</span></li>
      <li><strong>Findings report</strong><span>You're told what condition the vehicle is in.</span></li>
      <li><strong>Recommended repairs</strong><span>Anything needing attention is identified.</span></li>
      <li><strong>Quotation</strong><span>Any repair work is priced separately, in writing.</span></li>
      <li><strong>You decide</strong><span>Nothing goes ahead without your approval.</span></li>
      <li><strong>Work booked</strong><span>Approved work is scheduled with the workshop.</span></li>
    </ol>

    <div class="cols">
      <div class="card">
        <h2 class="card__h">What we need from you</h2>
        <ul class="ticks">
          <li>Your name and a WhatsApp number</li>
          <li>The vehicle year, make and model</li>
          <li>A preferred date, and morning or afternoon</li>
          <li>Anything you've noticed, if there is something</li>
        </ul>
      </div>
      <div class="card">
        <h2 class="card__h">What the 15 points are</h2>
        <?php mc_fillme("The official 15 inspection points",
            "The final list of 15 points, signed off by OH-PEL management. The knowledge base "
            . "forbids publishing or inventing these before that sign-off, so this box stays "
            . "until the approved list arrives."); ?>
        <p class="card__p">
          Diagnostic scanning may be a separate service depending on what your vehicle needs.
          We'll confirm that with you rather than assume it.
        </p>
      </div>
    </div>

    <div class="shots">
      <h2 class="sec__h">Booking it in the app</h2>
      <p class="sec__p">Stills from the booking flow, so you know what to expect.</p>
      <div class="shots__row">
        <?php mc_image_slot("app-inspection-1.png", "Selecting the 15-Point Vehicle Inspection in the Mechanic Connect app", 390, 844, "Still from the supplied inspection booking screen recording."); ?>
        <?php mc_image_slot("app-inspection-2.png", "Choosing OH-PEL AUTO and a date in the Mechanic Connect app", 390, 844, "Still from the supplied inspection booking screen recording."); ?>
        <?php mc_image_slot("app-inspection-3.png", "Reviewing the inspection booking in the Mechanic Connect app", 390, 844, "Still from the supplied inspection booking screen recording."); ?>
      </div>
    </div>

    <p class="related">
      Something wrong with the vehicle right now and you can't drive it?
      <a class="lnk" href="<?= e(mc_url("/roadside")) ?>">Start a roadside enquiry &rarr;</a>
    </p>
  </div>
</section>

<?php require __DIR__ . "/partials/footer.php"; ?>
