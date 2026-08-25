<?php
/**
 * parts.php — Request a Part. Single job: submit a parts request with vehicle details.
 *
 * Two requirements carry (build prompt §2.2, brief §9):
 *   - Collect chassis/VIN and allow a photo. The VIN is what stops the wrong part being sent.
 *   - State that Mechanic Connect assists with sourcing and connecting to suppliers. It does
 *     not promise availability, price or delivery time.
 */
declare(strict_types=1);
require __DIR__ . "/config.php";
require __DIR__ . "/partials/fillme.php";
require __DIR__ . "/partials/form.php";

$GLOBALS["mc_page_src"] = "web-parts";
$GLOBALS["mc_page_tag"] = "PART";  // KB §19 campaign tag
$mc_page  = "parts";
$mc_title = "Request a car part in Jamaica | " . MC_BUSINESS;
$mc_desc  = "Need a car part and don't know where to find it? Send the vehicle year, make, "
    . "model and chassis/VIN and Mechanic Connect Jamaica helps source it. Price and "
    . "availability confirmed before you pay.";
$mc_jsonld = [[
    "@type" => "Service",
    "name" => "Parts Request",
    "serviceType" => "Auto parts sourcing",
    "provider" => ["@id" => MC_DOMAIN . "/#business"],
    "description" => "Send vehicle and part details and Mechanic Connect assists with sourcing "
        . "and connecting to suppliers.",
]];

require __DIR__ . "/partials/head.php";
require __DIR__ . "/partials/header.php";
?>

<section class="lead-hd">
  <div class="wrap wrap--narrow">
    <h1 class="lead-hd__h">Need a car part and don't know where to find it?</h1>
    <p class="lead-hd__p">
      Send us the vehicle details and what you need. We help you find it &mdash; whether you're
      a vehicle owner or a mechanic waiting on a part to finish a job. Send the chassis/VIN if
      you have it; that is what stops the wrong part turning up.
    </p>
  </div>
</section>

<section class="lead-body">
  <div class="wrap wrap--narrow">

    <div class="notice">
      <h2 class="notice__h">How this works</h2>
      <p>
        Mechanic Connect assists with sourcing and connecting you to suppliers. We do not hold
        stock ourselves. Whether a part is available, what it costs, and whether it can be
        delivered to you all depend on the supplier and your location &mdash; so those are
        confirmed with you before anything is agreed.
      </p>
    </div>

    <?php mc_form("parts"); ?>

    <div class="cols">
      <div class="card">
        <h2 class="card__h">What we need from you</h2>
        <ul class="ticks">
          <li>Your name and a WhatsApp number</li>
          <li>Vehicle year, make and model</li>
          <li>Chassis / VIN where you have it</li>
          <li>What the part is &mdash; a description is fine</li>
          <li>Your parish</li>
          <li>A photo of the old part or the information plate, if you can</li>
        </ul>
      </div>
      <div class="card">
        <h2 class="card__h">What happens after you send it</h2>
        <ol class="steps">
          <li>We check the details are enough to identify the part correctly.</li>
          <li>We look for the part through the suppliers we work with.</li>
          <li>We come back to you on WhatsApp with what we've found.</li>
        </ol>
        <p class="hedge">
          We help you find the part. Availability, price and delivery are confirmed before you
          pay anything.
        </p>
        <p class="card__p card__p--muted">
          Delivery areas and charges:
          <?php mc_value(null, "Parts delivery areas and charges",
              "Which areas parts can be delivered to and what the charges are, in writing. "
              . "Until then the page says delivery is confirmed case by case, which is accurate."); ?>
        </p>
      </div>
    </div>

    <p class="related">
      Not sure which part you actually need?
      <a class="lnk" href="<?= e(mc_url("/inspection")) ?>">A <?= e(MC_INSPECTION_PRICE) ?> inspection will identify it &rarr;</a>
    </p>
  </div>
</section>

<?php require __DIR__ . "/partials/footer.php"; ?>
