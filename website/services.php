<?php
/**
 * services.php — Automotive Services. Single job: show what OH-PEL AUTO does, route to booking.
 *
 * The service list is the approved list from brief §8 / knowledge base §11. Nothing is added
 * to it here. Each is written as a result rather than a service name (build prompt §2.3).
 *
 * Prices: only the inspection is published. Every other price is quoted after inspection.
 * Do not invent, estimate or imply any other figure.
 */
declare(strict_types=1);
require __DIR__ . "/config.php";
require __DIR__ . "/partials/fillme.php";

$GLOBALS["mc_page_src"] = "web-services";
$GLOBALS["mc_page_tag"] = "OHPEL";  // KB §19 campaign tag
$mc_page  = "services";
$mc_title = "Automotive services in Jamaica - servicing, diagnostics, brakes, tyres | " . MC_BUSINESS;
$mc_desc  = "Servicing, diagnostics, repairs, brakes, suspension, tyres, batteries and parts "
    . "from " . MC_WORKSHOP . " through Mechanic Connect Jamaica. Work is quoted before it starts.";

/** Approved service categories. label => result-first sentence. */
$mc_services = [
    ["15-Point Vehicle Inspection", "A written picture of what condition your vehicle is actually in, for " . MC_INSPECTION_PRICE . ".", "/inspection"],
    ["General servicing", "The routine work that keeps a vehicle reliable, done on schedule instead of after it fails.", null],
    ["Vehicle repairs", "The fault found, quoted, and put right once you approve the quotation.", null],
    ["Diagnostics", "A warning light or an odd behaviour traced to its actual cause, instead of parts replaced on a guess.", null],
    ["Brake services", "Brakes that stop the car when you need them to, checked and replaced properly.", null],
    ["Suspension and front end", "The knocking, pulling and uneven tyre wear sorted at the source.", null],
    ["Tyre services", "Tyres that hold the road, fitted and balanced correctly.", null],
    ["Battery-related services", "A vehicle that starts every morning, and a charging system that isn't quietly killing the battery.", null],
    ["Parts", "The right part for your specific vehicle, identified from the chassis/VIN.", "/parts"],
    ["Preventative maintenance", "The small work now that stops the expensive failure later.", null],
    ["Selected fleet services", "Servicing and repair arrangements for businesses running more than one vehicle.", null],
];

$mc_jsonld = [[
    "@type" => "Service",
    "name" => "Automotive servicing and repair",
    "provider" => ["@id" => MC_DOMAIN . "/#business"],
    "hasOfferCatalog" => [
        "@type" => "OfferCatalog",
        "name" => "OH-PEL AUTO services",
        "itemListElement" => array_map(
            fn(array $s): array => ["@type" => "Offer",
                "itemOffered" => ["@type" => "Service", "name" => $s[0]]],
            $mc_services
        ),
    ],
]];

require __DIR__ . "/partials/head.php";
require __DIR__ . "/partials/header.php";
?>

<section class="lead-hd">
  <div class="wrap wrap--narrow">
    <h1 class="lead-hd__h">Not sure what's actually wrong with your vehicle?</h1>
    <p class="lead-hd__p">
      <?= e(MC_WORKSHOP) ?> is the workshop behind Mechanic Connect's service work. Here's what
      they do &mdash; and what each one actually gets you.
    </p>
  </div>
</section>

<section class="lead-body">
  <div class="wrap wrap--narrow">

    <ul class="svc">
      <?php foreach ($mc_services as [$name, $result, $href]): ?>
      <li class="svc__i">
        <h2 class="svc__h"><?= e($name) ?></h2>
        <p class="svc__p"><?= e($result) ?></p>
        <?php if ($href !== null): ?>
          <a class="lnk" href="<?= e(mc_url($href)) ?>">Start a request &rarr;</a>
        <?php endif; ?>
      </li>
      <?php endforeach; ?>
    </ul>

    <div class="notice notice--key">
      <h2 class="notice__h">About prices</h2>
      <p>
        The only price published on this site is the <?= e(MC_INSPECTION_PRICE) ?> 15-point
        inspection. Everything else depends on the vehicle, the diagnosis and the parts
        involved, so it is quoted after the vehicle has been looked at. You see the quotation
        and approve it before any work starts.
      </p>
    </div>

    <div class="cols">
      <div class="card">
        <h2 class="card__h">Where the workshop is</h2>
        <p class="card__p">
          <?php mc_value(MC_ADDRESS, "Workshop address", "OH-PEL AUTO street address, exactly as it should be published."); ?>
        </p>
        <p class="card__p">
          <strong>Open:</strong>
          <?php mc_value(MC_HOURS, "Workshop hours", "The days and times the workshop is open."); ?>
        </p>
      </div>
      <div class="card">
        <h2 class="card__h">Getting work booked</h2>
        <p class="card__p">
          Service work is requested through Mechanic Connect, or you can message us on WhatsApp
          and we'll walk you through it. If the vehicle can't be driven, start with a roadside
          enquiry instead.
        </p>
        <p><a class="lnk" href="<?= e(mc_url("/roadside")) ?>">Vehicle can't be driven? Start here &rarr;</a></p>
      </div>
    </div>

    <p class="related">
      Don't know what's wrong? Start with the
      <a class="lnk" href="<?= e(mc_url("/inspection")) ?>"><?= e(MC_INSPECTION_PRICE) ?> inspection &rarr;</a>
    </p>
  </div>
</section>

<?php require __DIR__ . "/partials/footer.php"; ?>
