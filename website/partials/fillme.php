<?php
/**
 * fillme.php — the amber placeholder box (build prompt §0, §4, §8 gate 13).
 *
 * Renders in place of any unsupplied client value. It is deliberately loud: the client's
 * outstanding to-do list is the set of these boxes visible on staging. It must be impossible
 * to miss and impossible to ship to live by accident, which is what check.sh gate 1 enforces.
 *
 * Usage:  mc_fillme("Roadside coverage", "Which parishes are actually served today, in writing.");
 */

declare(strict_types=1);

function mc_fillme(string $label, string $needed, string $size = ""): void
{
    $dims = $size !== "" ? ' <span class="fillme__dims">' . e($size) . '</span>' : "";
    echo '<div class="fillme" role="note">'
        . '<span class="fillme__tag">FILL ME</span> '
        . '<strong>' . e($label) . '</strong> &mdash; ' . e($needed) . $dims
        . '</div>';
}

/**
 * Render a config value, or the amber box if the client has not supplied it yet.
 * Never prints a guess and never prints an empty gap.
 */
function mc_value(?string $value, string $label, string $needed): void
{
    if (mc_filled($value)) {
        echo e($value);
        return;
    }
    mc_fillme($label, $needed);
}

/**
 * An image slot. Until the client sends the photo, this is a labelled box stating the exact
 * pixel dimensions needed (build prompt §5) — no stock automotive photography ships here.
 */
function mc_image_slot(string $file, string $alt, int $w, int $h, string $needed): void
{
    $path = __DIR__ . "/../assets/img/" . $file;
    if (is_file($path)) {
        echo '<img src="/assets/img/' . e($file) . '" alt="' . e($alt) . '"'
            . ' width="' . $w . '" height="' . $h . '" loading="lazy" decoding="async">';
        return;
    }
    // REQUIRED SWAP: drop the real photo at website/assets/img/<file> at the stated size.
    echo '<div class="imgslot" role="note" style="aspect-ratio:' . $w . '/' . $h . '">'
        . '<span class="fillme__tag">PHOTO</span> '
        . '<strong>' . e($file) . '</strong>'
        . '<span class="imgslot__dims">' . $w . ' &times; ' . $h . 'px</span>'
        . '<span class="imgslot__need">' . e($needed) . '</span>'
        . '</div>';
}
