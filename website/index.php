<?php
/**
 * index.php — Home. Single job: route the visitor to the right pathway in one tap.
 *
 * Traffic arrives from short-form video, on a phone, mid-problem, with very little patience.
 * The pathway grid order mirrors the paid-advertising priority in brief §13
 * (Roadside -> Inspection -> Parts -> Recruitment). Do not reorder it alphabetically or for
 * visual balance.
 */
declare(strict_types=1);
require __DIR__ . "/config.php";
require __DIR__ . "/partials/fillme.php";

$GLOBALS["mc_page_src"] = "web-home";
$mc_page  = "home";
$mc_title = "Car trouble in Jamaica? Roadside help, vehicle inspections and parts | " . MC_BUSINESS;
$mc_desc  = "Stranded, broken down or not sure what's wrong? Start a roadside enquiry, request "
    . "the " . MC_INSPECTION_PRICE . " 15-point vehicle inspection, or ask for a car part. "
    . "Mechanic Connect Jamaica, with " . MC_WORKSHOP . ".";

/** Brief §11 pathways, in campaign-priority order. icon => inline svg path data. */
$mc_paths = [
    ["/roadside", "Get Roadside Help", "Stranded, flat tyre, won't start, broke down.",
        "M12 2 1 21h22L12 2Zm0 5.5 7.1 12.3H4.9L12 7.5ZM11 11v4h2v-4h-2Zm0 5v2h2v-2h-2Z", "urgent"],
    ["/inspection", "Book a Vehicle Inspection &mdash; " . MC_INSPECTION_PRICE,
        "Stop guessing. Get the vehicle properly checked.",
        "M9 2v2H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2H9Zm0 4h6v1H9V6Zm-1 5h8v2H8v-2Zm0 4h8v2H8v-2Z", "gold"],
    ["/parts", "Request a Part", "Send the vehicle details, we help find it.",
        "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4Zm-1.4-8-.5 2.6a7.9 7.9 0 0 0-1.6.9L6 4.6 3.6 8l1.9 1.8a8 8 0 0 0 0 1.8L3.6 16 6 19.4l2.5-.9c.5.4 1 .7 1.6.9l.5 2.6h3l.5-2.6c.6-.2 1.1-.5 1.6-.9l2.5.9 2.4-3.4-1.9-1.8a8 8 0 0 0 0-1.8L20.4 8 18 4.6l-2.5.9a7.9 7.9 0 0 0-1.6-.9L13.4 2h-2.8Z", ""],
    ["/services", "Find Automotive Services", "Servicing, diagnostics, brakes, tyres and more.",
        "M20.7 7.7a5 5 0 0 1-6.6 6.6l-6.8 6.8a2 2 0 1 1-2.8-2.8l6.8-6.8a5 5 0 0 1 6.6-6.6l-3 3 2.4 2.4 3-3Z", ""],
    ["/join", "Join as a Mechanic / Garage", "Turn your skills. Help drivers. Earn more.",
        "M16 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-8 0a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-3 0-8 1.5-8 4.5V21h10v-3.5c0-1 .4-1.9 1-2.6A13 13 0 0 0 8 13Zm8 0c-.9 0-2 .1-3.1.4 1.3.9 2.1 2.1 2.1 3.6V21h9v-3.5c0-3-5-4.5-8-4.5Z", ""],
    ["/apps#customer", "Download the Customer App", "Request service and track it from your phone.",
        "M7 1h10a2 2 0 0 1 2 2v18a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2Zm0 4v14h10V5H7Zm5 15.2a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z", ""],
    ["/apps#garage", "Download the Garage App", "Receive job opportunities and quote for work.",
        "M3 9 12 3l9 6v11a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1V9Z", ""],
];

require __DIR__ . "/partials/head.php";
require __DIR__ . "/partials/header.php";
?>

<section class="hero">
  <div class="hero__media">
    <?php mc_image_slot("hero-ohpel.jpg", "A mechanic at work in the OH-PEL AUTO workshop",
        1600, 900, "A real photo of OH-PEL's own work. No stock photography."); ?>
  </div>
  <div class="hero__body wrap">
    <h1 class="hero__h">Car trouble?<br><span class="hero__h2">Mechanic Connect it.</span></h1>
    <p class="hero__sub">
      Stranded at the side of the road, or just not sure what that sound is? Start here.
      A full 15-point vehicle inspection with <?= e(MC_WORKSHOP) ?> is
      <strong><?= e(MC_INSPECTION_PRICE) ?></strong>.
    </p>
    <a class="btn btn--urgent btn--block btn--lg" href="<?= e(mc_url("/roadside")) ?>">
      Get Roadside Help
    </a>
    <p class="hero__alt"><a href="#pathways">Not an emergency? See all services &darr;</a></p>
  </div>
</section>

<section class="paths" id="pathways" aria-labelledby="paths-h">
  <div class="wrap">
    <h2 class="sr-only" id="paths-h">What do you need?</h2>
    <ul class="paths__grid">
      <?php foreach ($mc_paths as [$href, $label, $blurb, $icon, $tone]): ?>
      <li>
        <a class="tile <?= $tone !== "" ? "tile--" . e($tone) : "" ?>" href="<?= e(mc_url($href)) ?>">
          <svg class="tile__i" aria-hidden="true" viewBox="0 0 24 24" width="28" height="28"><path fill="currentColor" d="<?= $icon ?>"/></svg>
          <span class="tile__l"><?= $label ?></span>
          <span class="tile__b"><?= e($blurb) ?></span>
        </a>
      </li>
      <?php endforeach; ?>
    </ul>
  </div>
</section>

<section class="how" aria-labelledby="how-h">
  <div class="wrap">
    <h2 id="how-h" class="sec__h">How it works</h2>
    <ol class="how__steps">
      <li><span class="how__n">1</span><h3>Tell us the problem</h3>
        <p>On WhatsApp or through a short form. Plain English &mdash; you don't have to know what's wrong.</p></li>
      <li><span class="how__n">2</span><h3>We connect you to the right mechanic</h3>
        <p>We match what you've described to a provider who handles that kind of work.</p></li>
      <li><span class="how__n">3</span><h3>The work gets done</h3>
        <p>You approve the quotation before any repair starts. Nothing happens without your say-so.</p></li>
    </ol>
  </div>
</section>

<section class="about" aria-labelledby="about-h">
  <div class="wrap wrap--narrow">
    <h2 id="about-h" class="sec__h">What Mechanic Connect is</h2>
    <p>
      Mechanic Connect Jamaica is an automotive platform that connects vehicle owners with
      mechanics, garages, automotive services and auto-parts solutions. You can use it to
      request repairs, servicing, inspections, roadside assistance and parts help.
      <?= e(MC_WORKSHOP) ?> is the operating workshop behind the
      <?= e(MC_INSPECTION_PRICE) ?> inspection and much of the service work.
      Tell us what you need and we'll guide you to the right step.
    </p>
    <p><a class="lnk" href="<?= e(mc_url("/faq")) ?>">How it works, and the questions people ask &rarr;</a></p>
  </div>
</section>

<section class="band" aria-labelledby="band-h">
  <div class="wrap wrap--narrow">
    <h2 id="band-h" class="band__h">Need help with a vehicle right now?</h2>
    <div class="band__acts">
      <a class="btn btn--urgent btn--lg" href="<?= e(mc_url("/roadside")) ?>">Get Roadside Help</a>
      <a class="btn btn--wa btn--lg" rel="noopener"
         href="<?= e(mc_wa("Hi Mechanic Connect, I need help with my vehicle.")) ?>">Message on WhatsApp</a>
    </div>
  </div>
</section>

<?php require __DIR__ . "/partials/footer.php"; ?>
