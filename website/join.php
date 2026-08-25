<?php
/**
 * join.php — Join as a Mechanic / Garage. Single job: capture a supply-side application.
 *
 * Two audiences on one page, toggled, not two pages (build prompt §2.2): individual
 * mechanics / mobile mechanics / roadside agents, and garage owners. Both route to the
 * Garage App. The apprenticeship option carries an explicit line that availability is
 * subject to assessment and human review — the knowledge base forbids guaranteeing placement.
 *
 * The toggle is a pair of radio inputs read by CSS, so it works with JavaScript disabled.
 */
declare(strict_types=1);
require __DIR__ . "/config.php";
require __DIR__ . "/partials/fillme.php";
require __DIR__ . "/partials/form.php";

$GLOBALS["mc_page_src"] = "web-join";
$GLOBALS["mc_page_tag"] = "MEC";  // KB §19 campaign tag
$mc_page  = "join";
$mc_title = "Join as a mechanic, roadside agent or garage in Jamaica | " . MC_BUSINESS;
$mc_desc  = "Turn your skills. Help drivers. Earn more. Mechanic Connect Jamaica is taking on "
    . "experienced mechanics, mobile mechanics, roadside agents, tow operators and garages.";
$mc_jsonld = [[
    "@type" => "Service",
    "name" => "Service provider applications",
    "serviceType" => "Mechanic and garage recruitment",
    "provider" => ["@id" => MC_DOMAIN . "/#business"],
    "description" => "Applications from mechanics, mobile mechanics, roadside agents, tow "
        . "operators, garages and people interested in apprenticeship opportunities.",
]];

require __DIR__ . "/partials/head.php";
require __DIR__ . "/partials/header.php";
?>

<section class="lead-hd lead-hd--dark">
  <div class="wrap wrap--narrow">
    <h1 class="lead-hd__h">Turn your skills. Help drivers. Earn more.</h1>
    <p class="lead-hd__p">
      Drivers across Jamaica are looking for someone who can actually fix the problem.
      If you do this work, we want to hear from you &mdash; whether you run a garage, work
      mobile out of your own vehicle, or respond to roadside calls.
    </p>
  </div>
</section>

<section class="lead-body">
  <div class="wrap wrap--narrow">

    <div class="toggle">
      <input class="toggle__i" type="radio" name="aud" id="aud-ind" checked>
      <label class="toggle__l" for="aud-ind">I work on my own</label>
      <input class="toggle__i" type="radio" name="aud" id="aud-gar">
      <label class="toggle__l" for="aud-gar">I run a garage</label>

      <div class="toggle__p" data-pane="ind">
        <h2 class="card__h">Mechanics, mobile mechanics, roadside agents and tow operators</h2>
        <p>
          You keep doing the work you already do. We bring the customer to you. Roadside
          response is where we need people most &mdash; battery and starting problems, flat
          tyres, minor mechanical faults, fuel, and recovery where you're equipped for it.
        </p>
        <ul class="ticks">
          <li>Work comes through the Mechanic Connect Garage App</li>
          <li>You see the job before you take it</li>
          <li>Mobile and roadside availability counts for a lot</li>
        </ul>
      </div>

      <div class="toggle__p" data-pane="gar">
        <h2 class="card__h">Garage owners</h2>
        <p>
          List your garage and receive service requests from vehicle owners in your area. You
          quote for the work, the customer approves it, and the job runs through your shop the
          way it normally would.
        </p>
        <ul class="ticks">
          <li>Requests and quoting run through the Garage App</li>
          <li>You set your own quotation for each job</li>
          <li>Marketplace commission is 15% on completed jobs, with a minimum of J$500 and a maximum of J$25,000, subject to the applicable platform terms</li>
        </ul>
      </div>
    </div>

    <?php mc_form("provider"); ?>

    <div class="cols">
      <div class="card">
        <h2 class="card__h">What we need from you</h2>
        <ul class="ticks">
          <li>Your name and a WhatsApp number</li>
          <li>Your parish</li>
          <li>What you do &mdash; mechanic, mobile, garage, roadside, tow</li>
          <li>Years of experience and what you're strongest at</li>
          <li>Whether you can work mobile or roadside</li>
          <li>Your garage location, if you have one</li>
        </ul>
      </div>
      <div class="card">
        <h2 class="card__h">What happens after you apply</h2>
        <p class="card__p">
          Every application is read by a person on the Mechanic Connect team, who comes back to
          you on WhatsApp about the next step and what onboarding involves.
        </p>
        <p class="hedge">Applications are reviewed by a person. We'll be in touch about next steps.</p>
        <p class="card__p card__p--muted">
          Onboarding requirements:
          <?php mc_value(null, "Mechanic and garage onboarding requirements",
              "The documents, qualifications or steps someone actually needs to join, in writing."); ?>
        </p>
      </div>
    </div>

    <div class="notice">
      <h2 class="notice__h">Want to learn the trade?</h2>
      <p>
        We also hear from people who don't have the experience yet but want to build it. Choose
        <strong>Interested in apprenticeship</strong> in the form above and tell us where you're
        starting from. Training and apprenticeship opportunities depend on availability and on
        an assessment, and every enquiry is reviewed by a person &mdash; so this is an enquiry,
        not a place on a programme.
      </p>
      <p class="card__p card__p--muted">
        Who qualifies:
        <?php mc_value(null, "Apprenticeship eligibility",
            "The eligibility and selection rules, in writing, so the page can say who qualifies."); ?>
      </p>
    </div>

    <p class="related">
      Ready to work?
      <a class="lnk" href="<?= e(mc_url("/apps#garage")) ?>">Get the Mechanic Connect Garage App &rarr;</a>
    </p>
  </div>
</section>

<?php require __DIR__ . "/partials/footer.php"; ?>
