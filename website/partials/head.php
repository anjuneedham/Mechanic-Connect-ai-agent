<?php
/**
 * head.php — document head, fonts, styles and JSON-LD.
 *
 * Each page sets before including this file:
 *   $mc_title  string  unique <title>, names the service
 *   $mc_desc   string  unique meta description, names the service and the parishes
 *   $mc_page   string  slug used for the body class and nav highlighting
 *   $mc_jsonld array   optional extra schema graph nodes (Service, FAQPage, ...)
 *
 * Structured data only ever describes facts the client has actually supplied. Address,
 * opening hours and service area are omitted from the schema entirely while they are
 * unfilled — an amber box on the page is honest, invented JSON-LD is not (§8 gate 13).
 */

declare(strict_types=1);

$mc_title  = $mc_title  ?? MC_BUSINESS;
$mc_desc   = $mc_desc   ?? "Vehicle problem in Jamaica? Start with Mechanic Connect.";
$mc_page   = $mc_page   ?? "home";
$mc_jsonld = $mc_jsonld ?? [];

// Build prompt §6.3: the staging copy must never be indexed.
$mc_is_staging = str_contains($_SERVER["REQUEST_URI"] ?? "", "/staging/")
    || str_contains($_SERVER["SCRIPT_NAME"] ?? "", "/staging/");

$mc_canonical = MC_DOMAIN . strtok($_SERVER["REQUEST_URI"] ?? "/", "?");

// --- LocalBusiness: only properties backed by supplied values ------------------
$mc_business = [
    "@type"    => "AutoRepair",
    "@id"      => MC_DOMAIN . "/#business",
    "name"     => MC_BUSINESS,
    "url"      => MC_DOMAIN,
    "description" => "Mechanic Connect Jamaica connects vehicle owners with mechanics, "
        . "garages, automotive services and auto-parts solutions.",
];
if (mc_filled(MC_ADDRESS)) {
    $mc_business["address"] = ["@type" => "PostalAddress", "streetAddress" => MC_ADDRESS,
        "addressCountry" => "JM"];
}
if (mc_filled(MC_HOURS)) {
    $mc_business["openingHours"] = MC_HOURS;
}
if (mc_filled(MC_ROADSIDE_COVERAGE)) {
    $mc_business["areaServed"] = MC_ROADSIDE_COVERAGE;
}
if (mc_filled(MC_PHONE)) {
    $mc_business["telephone"] = MC_PHONE;
}

$mc_graph = array_merge([$mc_business], $mc_jsonld);
?>
<!DOCTYPE html>
<html lang="en-JM">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title><?= e($mc_title) ?></title>
<meta name="description" content="<?= e($mc_desc) ?>">
<link rel="canonical" href="<?= e($mc_canonical) ?>">
<?php if ($mc_is_staging): ?>
<meta name="robots" content="noindex, nofollow">
<?php endif; ?>
<meta name="theme-color" content="#12161c">

<meta property="og:type" content="website">
<meta property="og:site_name" content="<?= e(MC_BUSINESS) ?>">
<meta property="og:title" content="<?= e($mc_title) ?>">
<meta property="og:description" content="<?= e($mc_desc) ?>">
<meta property="og:url" content="<?= e($mc_canonical) ?>">
<meta property="og:image" content="<?= e(MC_DOMAIN) ?>/assets/img/og-default.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">

<link rel="icon" href="/assets/logo/favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/assets/logo/apple-touch-icon.png">

<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Archivo:wght@500;700;900&family=Inter:wght@400;500;600;700&display=swap">
<link rel="stylesheet" href="/styles.css?v=1">

<script type="application/ld+json">
<?= json_encode(
    ["@context" => "https://schema.org", "@graph" => $mc_graph],
    JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT
) ?>
</script>
</head>
<body class="page-<?= e($mc_page) ?>" data-campaign-tag="<?= e(mc_campaign_tag()) ?>">
<a class="skip" href="#main">Skip to content</a>
