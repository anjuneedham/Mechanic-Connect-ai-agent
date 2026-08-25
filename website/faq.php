<?php
/**
 * faq.php — How It Works & FAQ. Single job: answer the questions that stall a decision.
 *
 * The question list comes from the knowledge-base topics in brief §8. The last two entries are
 * the trust block (build prompt §2.3): what actually affects the price of a repair, and what
 * we will not do. No competitor site in this market pre-answers either.
 *
 * One array drives both the visible accordion and the FAQPage JSON-LD, so the structured data
 * can never drift from what is on the page. Answers are plain text — no invented policy,
 * no price except the inspection, no claim about dispatch, confirmation or timing.
 */
declare(strict_types=1);
require __DIR__ . "/config.php";
require __DIR__ . "/partials/fillme.php";

$GLOBALS["mc_page_src"] = "web-faq";
$GLOBALS["mc_page_tag"] = "APP";  // KB §19 campaign tag
$mc_page  = "faq";
$mc_title = "How Mechanic Connect works - questions before you decide | " . MC_BUSINESS;
$mc_desc  = "How Mechanic Connect Jamaica works: registering, adding a vehicle, requesting "
    . "service and roadside assistance, parts requests, quotations, payment and request status.";

$mc_faqs = [
    ["What is Mechanic Connect?",
        "Mechanic Connect Jamaica is an automotive platform that connects vehicle owners with "
        . "mechanics, garages, automotive services and auto-parts solutions. You can use it to "
        . "request repairs, servicing, inspections, roadside assistance and parts help. "
        . MC_WORKSHOP . " is the operating workshop behind the inspection offer and much of "
        . "the service work."],
    ["How do I register?",
        "Download the Mechanic Connect Customer App and create an account with your name and "
        . "phone number. If you get stuck at any point, message us on WhatsApp and tell us "
        . "which screen you're on."],
    ["How do I add my vehicle?",
        "In the Customer App you add each vehicle once - year, make, model and registration "
        . "where required. After that you request work against the vehicle instead of "
        . "re-entering the details every time."],
    ["How do I request a service?",
        "Choose the service in the Customer App, select the vehicle, and describe the problem. "
        . "You don't need to diagnose it yourself - a sound, a warning light, a vibration or "
        . "a change in how it drives is enough to start with."],
    ["How does roadside assistance work?",
        "Tell us where you are, what happened and what the vehicle is. We look for a provider "
        . "who covers your location and handles that problem, and we come back to you on "
        . "WhatsApp. Availability depends on your location and the time of day, so nothing is "
        . "settled until we confirm it with you."],
    ["How do parts requests work?",
        "Send the vehicle year, make, model and chassis/VIN along with the part you need. The "
        . "VIN matters - it is what stops the wrong part being supplied. We help source the "
        . "part, and availability, price and delivery are confirmed with you before you pay "
        . "anything."],
    ["How do bookings work?",
        "A form on this website or a message on WhatsApp starts a request. It is not a "
        . "confirmed booking on its own. We come back to you on WhatsApp to agree the details, "
        . "and the booking is confirmed at that point."],
    ["How do quotations work?",
        "Repair work is quoted after the vehicle has been looked at, because the cost depends "
        . "on the diagnosis and the parts involved. You see the quotation and approve it "
        . "before any work starts. Nothing goes ahead on assumption."],
    ["How does payment work?",
        "Payment steps for app bookings are completed in the Mechanic Connect app, and the "
        . "available methods are shown to you at that point. The " . MC_INSPECTION_PRICE
        . " inspection is the only price published on this site; everything else is quoted "
        . "first and approved by you."],
    ["How do I check the status of my request?",
        "Open the request in the Customer App to see where it has reached. If the status isn't "
        . "clear or the request isn't showing, message us on WhatsApp with your name and the "
        . "vehicle and we'll look into it."],
    ["What actually affects the price of a repair?",
        "Four things, mostly: what the diagnosis turns out to be, which parts the vehicle needs "
        . "and whether they're easy to get, how much labour the job takes, and whether anything "
        . "else is found along the way. That last one is why the inspection exists - it is "
        . "cheaper to find out first than to be surprised halfway through a repair."],
    ["What won't you do?",
        "We won't diagnose your vehicle definitively over chat, and we won't tell you a vehicle "
        . "is safe to drive without it being properly looked at. We won't quote a repair price "
        . "before the vehicle has been assessed, promise a part is in stock before checking, or "
        . "tell you a provider is on the way before one has actually taken the job. If we don't "
        . "know something yet, we say so."],
];

$mc_jsonld = [[
    "@type" => "FAQPage",
    "mainEntity" => array_map(
        fn(array $f): array => [
            "@type" => "Question",
            "name" => $f[0],
            "acceptedAnswer" => ["@type" => "Answer", "text" => $f[1]],
        ],
        $mc_faqs
    ),
]];

require __DIR__ . "/partials/head.php";
require __DIR__ . "/partials/header.php";
?>

<section class="lead-hd">
  <div class="wrap wrap--narrow">
    <h1 class="lead-hd__h">How it works, and the things people ask first</h1>
    <p class="lead-hd__p">
      If the answer you need isn't here, message us on WhatsApp. A real person picks it up.
    </p>
  </div>
</section>

<section class="lead-body">
  <div class="wrap wrap--narrow">
    <div class="faq">
      <?php foreach ($mc_faqs as $i => [$q, $a]): ?>
      <details class="faq__i"<?= $i === 0 ? " open" : "" ?>>
        <summary class="faq__q"><h2><?= e($q) ?></h2></summary>
        <div class="faq__a"><p><?= e($a) ?></p></div>
      </details>
      <?php endforeach; ?>
    </div>

    <div class="notice">
      <h2 class="notice__h">Approved payment methods</h2>
      <?php mc_fillme("Payment methods",
          "The payment methods customers may actually use, in writing, so this page can name "
          . "them instead of describing the process in general terms."); ?>
    </div>

    <div class="notice notice--key">
      <h2 class="notice__h">Still not sure what you need?</h2>
      <p>
        Tell us what the vehicle is doing. You don't have to know the cause &mdash; describing
        the symptom is enough for us to point you at the right next step.
      </p>
      <p>
        <a class="btn btn--wa" rel="noopener"
           href="<?= e(mc_wa("Hi Mechanic Connect, I have a question about my vehicle.")) ?>">Ask on WhatsApp</a>
      </p>
    </div>
  </div>
</section>

<?php require __DIR__ . "/partials/footer.php"; ?>
