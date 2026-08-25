<?php
/**
 * footer.php — footer, sticky mobile bar and scripts (build prompt §2.1.8, §2.4).
 *
 * The sticky bottom bar is the highest-impact element on the site. It must never cover a
 * form's submit button: styles.css hides it whenever a lead form has focus (CSS :has, no JS
 * required) and the body carries bottom padding so it never overlaps page content.
 */
declare(strict_types=1);
?>
</main>

<footer class="ftr">
  <div class="wrap">
    <div class="ftr__grid">

      <div class="ftr__col">
        <h2 class="ftr__h"><?= e(MC_BUSINESS) ?></h2>
        <p class="ftr__line">Operating workshop: <?= e(MC_WORKSHOP) ?></p>

        <p class="ftr__line"><strong>Address</strong><br>
          <?php mc_value(MC_ADDRESS, "Workshop address", "OH-PEL AUTO street address, exactly as it should be published."); ?>
        </p>
        <p class="ftr__line"><strong>Opening hours</strong><br>
          <?php mc_value(MC_HOURS, "Workshop hours", "The days and times the workshop is open."); ?>
        </p>
        <p class="ftr__line"><strong>Roadside service area</strong><br>
          <?php mc_value(MC_ROADSIDE_COVERAGE, "Roadside coverage", "Which parishes are actually served today, in writing."); ?>
        </p>
      </div>

      <div class="ftr__col">
        <h2 class="ftr__h">Contact</h2>
        <p class="ftr__line">
          <a class="ftr__wa" rel="noopener"
             href="<?= e(mc_wa("Hi Mechanic Connect, I have a question.")) ?>">Message us on WhatsApp</a>
        </p>
        <?php if (mc_filled(MC_PHONE)): ?>
        <p class="ftr__line"><a href="tel:<?= e(preg_replace('/[^0-9+]/', '', MC_PHONE)) ?>"><?= e(MC_PHONE) ?></a></p>
        <?php else: ?>
        <p class="ftr__line"><?php mc_fillme("Voice phone number", "A number for the tel: link, or confirm in writing that WhatsApp is the only contact channel."); ?></p>
        <?php endif; ?>
        <p class="ftr__line"><a href="<?= e(MC_DOMAIN) ?>"><?= e(str_replace("https://", "", MC_DOMAIN)) ?></a></p>
      </div>

      <div class="ftr__col">
        <h2 class="ftr__h">Pages</h2>
        <ul class="ftr__nav">
          <?php foreach (mc_pages() as [$href, $label, $blurb]): ?>
          <li><a href="<?= e(mc_url($href)) ?>"><?= e($label) ?></a></li>
          <?php endforeach; ?>
        </ul>
      </div>

    </div>

    <p class="ftr__note">
      Sending a request through this website starts an enquiry. It is not a confirmed booking
      and it does not assign a provider. Response times depend on provider availability and
      the time of day, and are not guaranteed. We confirm every request by WhatsApp.
    </p>

    <p class="ftr__legal">
      &copy; <?= date("Y") ?> <?= e(MC_BUSINESS) ?>. Operated with <?= e(MC_WORKSHOP) ?>.
    </p>
  </div>
</footer>

<div class="mbar" role="group" aria-label="Quick actions">
  <a class="mbar__b mbar__b--urgent" href="<?= e(mc_url("/roadside")) ?>">Roadside Help</a>
  <a class="mbar__b mbar__b--wa" rel="noopener"
     href="<?= e(mc_wa("Hi Mechanic Connect, I need help with my vehicle.")) ?>">WhatsApp</a>
</div>

<script src="/app.js?v=1" defer></script>
</body>
</html>
