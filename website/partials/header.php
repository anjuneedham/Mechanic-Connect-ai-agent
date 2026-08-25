<?php
/**
 * header.php — sticky header (build prompt §2.1.1).
 *
 * Logo left, WhatsApp and Roadside Help right, collapsing to icons under 480px. The menu is
 * a <details> element so the full navigation works with JavaScript disabled (§3.2).
 */
declare(strict_types=1);

$mc_here = $mc_page ?? "home";
?>
<header class="hdr">
  <div class="hdr__in">
    <a class="hdr__brand" href="<?= e(mc_url("/")) ?>" aria-label="<?= e(MC_BUSINESS) ?> home">
      <img src="/assets/logo/mechanic-connect.svg" alt="<?= e(MC_BUSINESS) ?>"
           width="150" height="32" class="hdr__logo">
    </a>

    <div class="hdr__acts">
      <a class="btn btn--wa btn--sm" rel="noopener"
         href="<?= e(mc_wa("Hi Mechanic Connect, I need help with my vehicle.")) ?>">
        <svg class="ico" aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12.04 2c-5.5 0-9.96 4.46-9.96 9.96 0 1.76.46 3.48 1.34 5L2 22l5.2-1.36a9.9 9.9 0 0 0 4.84 1.24h.01c5.5 0 9.96-4.46 9.96-9.96 0-2.66-1.04-5.16-2.92-7.04A9.88 9.88 0 0 0 12.04 2Zm5.8 14.06c-.24.68-1.42 1.32-1.96 1.36-.5.06-1.14.08-1.84-.12a16.6 16.6 0 0 1-1.66-.62c-2.92-1.26-4.82-4.2-4.96-4.4-.14-.2-1.2-1.6-1.2-3.04 0-1.44.76-2.16 1.02-2.44.26-.28.58-.36.78-.36l.56.02c.18 0 .42-.06.66.5.24.58.82 2 .9 2.14.08.14.12.3.02.5-.1.2-.14.32-.28.5l-.42.48c-.14.14-.28.3-.12.58.16.28.72 1.18 1.54 1.92 1.06.94 1.94 1.24 2.22 1.38.28.14.44.12.6-.08.16-.2.7-.8.88-1.08.18-.28.36-.24.6-.14.24.1 1.54.72 1.8.86.26.14.44.2.5.32.06.12.06.68-.18 1.34Z"/></svg>
        <span class="btn__t">WhatsApp</span>
      </a>
      <a class="btn btn--urgent btn--sm" href="<?= e(mc_url("/roadside")) ?>">
        <svg class="ico" aria-hidden="true" viewBox="0 0 24 24" width="18" height="18"><path fill="currentColor" d="M12 2 1 21h22L12 2Zm0 5.5 7.1 12.3H4.9L12 7.5ZM11 11v4h2v-4h-2Zm0 5v2h2v-2h-2Z"/></svg>
        <span class="btn__t">Roadside Help</span>
      </a>

      <details class="menu">
        <summary class="menu__btn" aria-label="Open menu">
          <svg class="ico" aria-hidden="true" viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M3 6h18v2H3V6Zm0 5h18v2H3v-2Zm0 5h18v2H3v-2Z"/></svg>
        </summary>
        <nav class="menu__nav" aria-label="Main">
          <ul>
            <?php foreach (mc_pages() as [$href, $label, $blurb]): ?>
            <li>
              <a href="<?= e(mc_url($href)) ?>"<?= $mc_here === trim($href, "/") ? ' aria-current="page"' : "" ?>>
                <strong><?= e($label) ?></strong><span><?= e($blurb) ?></span>
              </a>
            </li>
            <?php endforeach; ?>
          </ul>
        </nav>
      </details>
    </div>
  </div>
</header>
<main id="main">
