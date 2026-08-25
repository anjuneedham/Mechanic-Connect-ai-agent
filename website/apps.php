<?php
/**
 * apps.php — Get the Apps. Two clearly separated sections, #customer and #garage.
 *
 * If a store link is unsupplied, the amber box renders IN PLACE OF the button — never a dead
 * button, never a "#" href (build prompt §2.3). check.sh gate 1 greps for both.
 */
declare(strict_types=1);
require __DIR__ . "/config.php";
require __DIR__ . "/partials/fillme.php";

$GLOBALS["mc_page_src"] = "web-apps";
$GLOBALS["mc_page_tag"] = "APP";  // KB §19 campaign tag
$mc_page  = "apps";
$mc_title = "Get the Mechanic Connect Customer App and Garage App | " . MC_BUSINESS;
$mc_desc  = "Download the Mechanic Connect Customer App to request service, roadside "
    . "assistance and parts, or the Garage App to receive job opportunities and quote for work.";

/**
 * Render a store button, or the amber box naming the link that is missing.
 * Never emits a placeholder href.
 */
function mc_store(string $url, string $store, string $app): void
{
    if (mc_filled($url)) {
        echo '<a class="store" rel="noopener" href="' . e($url) . '">'
            . '<span class="store__s">Get it on</span>'
            . '<span class="store__n">' . e($store) . '</span></a>';
        return;
    }
    mc_fillme($app . " on " . $store, "The published store URL. Until it arrives this stays a "
        . "placeholder rather than a button that goes nowhere.");
}

require __DIR__ . "/partials/head.php";
require __DIR__ . "/partials/header.php";
?>

<section class="lead-hd">
  <div class="wrap wrap--narrow">
    <h1 class="lead-hd__h">Two apps. Pick the one that's you.</h1>
    <p class="lead-hd__p">
      If you own a vehicle, you want the Customer App. If you fix vehicles for a living, you
      want the Garage App.
    </p>
  </div>
</section>

<section class="lead-body">
  <div class="wrap wrap--narrow">

    <div class="appblk" id="customer">
      <h2 class="sec__h">Mechanic Connect Customer App</h2>
      <p class="sec__p">For vehicle owners.</p>
      <ul class="ticks">
        <li>Request roadside assistance, servicing, repairs and inspections</li>
        <li>Add your vehicles once, then request against them</li>
        <li>Follow a request through quotation and booking to completion</li>
      </ul>
      <div class="stores">
        <?php mc_store(MC_APP_CUSTOMER_IOS, "the App Store", "Customer App"); ?>
        <?php mc_store(MC_APP_CUSTOMER_ANDROID, "Google Play", "Customer App"); ?>
      </div>
      <div class="shots__row">
        <?php mc_image_slot("app-customer-1.png", "The Mechanic Connect Customer App home screen", 390, 844, "Real screenshot from the Customer App."); ?>
        <?php mc_image_slot("app-customer-2.png", "Requesting a service in the Mechanic Connect Customer App", 390, 844, "Real screenshot from the Customer App."); ?>
      </div>
      <p><a class="lnk" href="<?= e(mc_url("/faq")) ?>">How requests, quotations and payment work &rarr;</a></p>
    </div>

    <div class="appblk appblk--alt" id="garage">
      <h2 class="sec__h">Mechanic Connect Garage App</h2>
      <p class="sec__p">For mechanics, mobile mechanics, roadside agents and garages.</p>
      <ul class="ticks">
        <li>Receive customer requests in your area</li>
        <li>Quote for work and respond to jobs</li>
        <li>Manage job status and parts-related requests</li>
      </ul>
      <div class="stores">
        <?php mc_store(MC_APP_GARAGE_IOS, "the App Store", "Garage App"); ?>
        <?php mc_store(MC_APP_GARAGE_ANDROID, "Google Play", "Garage App"); ?>
      </div>
      <div class="shots__row">
        <?php mc_image_slot("app-garage-1.png", "The Mechanic Connect Garage App job list", 390, 844, "Real screenshot from the Garage App."); ?>
        <?php mc_image_slot("app-garage-2.png", "Quoting for a job in the Mechanic Connect Garage App", 390, 844, "Real screenshot from the Garage App."); ?>
      </div>
      <p><a class="lnk" href="<?= e(mc_url("/join")) ?>">Not signed up as a provider yet? Apply here &rarr;</a></p>
    </div>

    <div class="notice">
      <h2 class="notice__h">Can't get the app working?</h2>
      <p>
        Message us on WhatsApp and tell us which app you're on, whether it's Android or iPhone,
        and what you were trying to do. A screenshot of the message you're seeing helps most.
      </p>
      <p>
        <a class="btn btn--wa" rel="noopener"
           href="<?= e(mc_wa("Hi Mechanic Connect, I'm having trouble with the app.")) ?>">Get app help on WhatsApp</a>
      </p>
    </div>
  </div>
</section>

<?php require __DIR__ . "/partials/footer.php"; ?>
