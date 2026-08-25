<?php
/**
 * 404.php — not found. Routed here by .htaccess ErrorDocument.
 *
 * A 404 on a phone mid-problem is still a lead. It routes, it does not apologise.
 */
declare(strict_types=1);
require __DIR__ . "/config.php";
require __DIR__ . "/partials/fillme.php";

http_response_code(404);

$GLOBALS["mc_page_src"] = "web-404";
$mc_page  = "notfound";
$mc_title = "Page not found | " . MC_BUSINESS;
$mc_desc  = "That page isn't here. Start a roadside enquiry, request an inspection or ask for a part.";

require __DIR__ . "/partials/head.php";
require __DIR__ . "/partials/header.php";
?>

<section class="lead-hd">
  <div class="wrap wrap--narrow">
    <h1 class="lead-hd__h">That page isn't here.</h1>
    <p class="lead-hd__p">
      The link may be old or mistyped. If you're stuck with a vehicle right now, go straight to
      roadside help &mdash; don't spend time hunting for the right page.
    </p>
  </div>
</section>

<section class="lead-body">
  <div class="wrap wrap--narrow">
    <p>
      <a class="btn btn--urgent btn--block btn--lg" href="<?= e(mc_url("/roadside")) ?>">Get Roadside Help</a>
    </p>
    <ul class="ftr__nav ftr__nav--big">
      <?php foreach (mc_pages() as [$href, $label, $blurb]): ?>
      <li><a href="<?= e(mc_url($href)) ?>"><strong><?= e($label) ?></strong> &mdash; <?= e($blurb) ?></a></li>
      <?php endforeach; ?>
    </ul>
  </div>
</section>

<?php require __DIR__ . "/partials/footer.php"; ?>
