<?php
/**
 * submit.php — the single POST endpoint for all four lead forms (build prompt §3.3).
 *
 * Order of operations matters here. The CSV write happens BEFORE the email, and an email
 * failure never changes the outcome: a lead that reaches this script is never lost to a
 * mail() error, a full mailbox or a misconfigured MTA. The CSV in ../mc-leads/ is the record
 * of truth; the email is a notification.
 *
 * ../mc-leads/ sits OUTSIDE public_html, so leads.csv is not reachable over HTTP at all. The
 * .htaccess written alongside it is belt and braces for the case where someone later moves
 * the directory inside the webroot by accident.
 */
declare(strict_types=1);
require __DIR__ . "/config.php";

// ---------------------------------------------------------------- storage location

/**
 * One level above the document root. On Hostinger this resolves to /home/<user>/mc-leads
 * when the site lives in /home/<user>/public_html, and to public_html/mc-leads when the site
 * is deployed into a subfolder such as /staging — which is still outside the staging copy and
 * still protected by the .htaccess below.
 */
const MC_STORE = __DIR__ . "/../mc-leads";

function mc_store_dir(): string
{
    if (!is_dir(MC_STORE)) {
        @mkdir(MC_STORE, 0750, true);
    }
    // Belt and braces: refuse HTTP access even if this directory ever lands in the webroot.
    $guard = MC_STORE . "/.htaccess";
    if (is_dir(MC_STORE) && !is_file($guard)) {
        @file_put_contents($guard, "Require all denied\n" .
            "<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n");
    }
    return MC_STORE;
}

// ---------------------------------------------------------------- helpers

function mc_in(string $key, int $max = 200): string
{
    $raw = $_POST[$key] ?? "";
    if (!is_string($raw)) {
        return "";
    }
    // Strip control characters, collapse whitespace, cap length.
    $clean = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/u', "", $raw);
    $clean = trim(preg_replace('/\s+/u', " ", (string) $clean));
    return mb_substr($clean, 0, $max);
}

/** A usable Jamaican contact number is what makes a lead a lead. Format only, not existence. */
function mc_valid_phone(string $v): bool
{
    $digits = preg_replace('/\D/', "", $v);
    return strlen((string) $digits) >= 7 && strlen((string) $digits) <= 15;
}

function mc_client_ip(): string
{
    $ip = $_SERVER["REMOTE_ADDR"] ?? "0.0.0.0";
    return filter_var($ip, FILTER_VALIDATE_IP) ? $ip : "0.0.0.0";
}

/**
 * File-based rate limit: 5 submissions per IP per 10 minutes (§3.2). No CAPTCHA — it costs
 * more leads than it saves in this market.
 */
function mc_rate_limited(string $ip): bool
{
    $dir = mc_store_dir() . "/rate";
    if (!is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    $file = $dir . "/" . hash("sha256", $ip) . ".json";
    $now  = time();
    $hits = [];
    if (is_file($file)) {
        $decoded = json_decode((string) @file_get_contents($file), true);
        if (is_array($decoded)) {
            $hits = array_values(array_filter(
                $decoded,
                fn($t): bool => is_int($t) && $t > $now - 600
            ));
        }
    }
    if (count($hits) >= 5) {
        return true;
    }
    $hits[] = $now;
    @file_put_contents($file, json_encode($hits), LOCK_EX);
    return false;
}

/**
 * Stop with an explanation and a WhatsApp escape hatch. Always exits.
 *
 * Return type is void rather than never so the file parses on PHP 8.0, which build prompt
 * §6.1 names as the floor.
 */
function mc_bail(string $reason, int $code = 400): void
{
    http_response_code($code);
    header("Content-Type: text/html; charset=utf-8");
    echo '<!doctype html><meta charset="utf-8"><title>Request not sent</title>'
        . '<style>body{font:16px/1.5 system-ui;margin:0;padding:2rem;background:#12161c;color:#fff}'
        . 'a{color:#ffb020}</style>'
        . '<h1>We couldn\'t send that request</h1><p>' . e($reason) . '</p>'
        . '<p><a href="/">Back to the homepage</a> &middot; '
        . '<a href="' . e(mc_wa("Hi Mechanic Connect, the website form wouldn't send my request."))
        . '">Send it on WhatsApp instead</a></p>';
    exit;
}

// ---------------------------------------------------------------- field sets

/**
 * label => [post key, required]. Mirrors partials/form.php exactly. The label is what appears
 * in the CSV header, the email and the thanks-page recap, so it is written for a human
 * reading a lead, not for a database.
 */
function mc_fields(string $type): array
{
    return [
        "roadside" => [
            "Name" => ["name", true],
            "WhatsApp" => ["whatsapp", true],
            "Location" => ["location", true],
            "Coordinates" => ["coords", false],
            "Problem" => ["problem", false],
            "Vehicle" => ["vehicle", true],
        ],
        "inspection" => [
            "Name" => ["name", true],
            "WhatsApp" => ["whatsapp", true],
            "Vehicle" => ["vehicle", true],
            "Preferred date" => ["date", true],
            "Preferred time" => ["time", false],
            "Notes" => ["notes", false],
        ],
        "parts" => [
            "Name" => ["name", true],
            "WhatsApp" => ["whatsapp", true],
            "Vehicle" => ["vehicle", true],
            "Chassis/VIN" => ["vin", false],
            "Part required" => ["part", true],
            "Parish" => ["parish", true],
        ],
        "provider" => [
            "Name" => ["name", true],
            "WhatsApp" => ["whatsapp", true],
            "Parish" => ["parish", true],
            "I am a" => ["role", true],
            "Years of experience" => ["experience", false],
            "Areas of expertise" => ["expertise", false],
            "Mobile/roadside" => ["mobile", false],
            "Garage location" => ["garage_location", false],
        ],
    ][$type] ?? [];
}

/**
 * The canonical CSV schema: every column any lead type can produce, in a fixed order.
 *
 * APPEND ONLY. Adding a column in the middle, or renaming one, shifts every historical row
 * out of alignment when the file is opened as a spreadsheet.
 */
function mc_csv_columns(): array
{
    return [
        "timestamp", "type",
        "Name", "WhatsApp",
        "Location", "Coordinates", "Problem",
        "Vehicle", "Preferred date", "Preferred time", "Notes",
        "Chassis/VIN", "Part required", "Parish", "Photo",
        "I am a", "Years of experience", "Areas of expertise", "Mobile/roadside",
        "Garage location",
        "source", "ip", "user_agent",
    ];
}

// ---------------------------------------------------------------- photo upload

/**
 * Parts photo. Validates the MIME type from the file contents, never the extension, and
 * renames to a random filename so an uploaded name can never influence the path.
 */
function mc_photo(): string
{
    if (!isset($_FILES["photo"]) || ($_FILES["photo"]["error"] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        return "";
    }
    $tmp = $_FILES["photo"]["tmp_name"] ?? "";
    if (!is_uploaded_file($tmp) || ($_FILES["photo"]["size"] ?? 0) > 5 * 1024 * 1024) {
        return "";
    }
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($tmp);
    $ext  = ["image/jpeg" => "jpg", "image/png" => "png", "image/webp" => "webp"][$mime] ?? null;
    if ($ext === null) {
        return "";
    }
    $dir = mc_store_dir() . "/uploads";
    if (!is_dir($dir)) {
        @mkdir($dir, 0750, true);
    }
    $name = date("Ymd-His") . "-" . bin2hex(random_bytes(8)) . "." . $ext;
    return @move_uploaded_file($tmp, $dir . "/" . $name) ? $name : "";
}

// ---------------------------------------------------------------- run

if (($_SERVER["REQUEST_METHOD"] ?? "GET") !== "POST") {
    header("Location: /", true, 303);
    exit;
}

$type = mc_in("type", 20);
if (!array_key_exists($type, ["roadside" => 1, "inspection" => 1, "parts" => 1, "provider" => 1])) {
    mc_bail("That form wasn't recognised. Please try again from the page you started on.");
}

// Honeypot: a real visitor never sees this field, so a filled value is a bot.
if (mc_in("company_url", 200) !== "") {
    mc_bail("That request looked automated. If this was a mistake, send it on WhatsApp instead.");
}

if (mc_rate_limited(mc_client_ip())) {
    mc_bail("That's several requests in a short time. Give it a few minutes, or send it on "
        . "WhatsApp and we'll pick it up straight away.", 429);
}

$spec   = mc_fields($type);
$values = [];
$missing = [];
foreach ($spec as $label => [$key, $required]) {
    $len = in_array($key, ["notes", "expertise", "part"], true) ? 800 : 200;
    $val = mc_in($key, $len);
    if ($required && $val === "") {
        $missing[] = $label;
    }
    $values[$label] = $val;
}

if (($values["WhatsApp"] ?? "") !== "" && !mc_valid_phone($values["WhatsApp"])) {
    $missing[] = "a usable WhatsApp number";
}

if ($missing !== []) {
    mc_bail("We still need: " . implode(", ", $missing) . ". Please go back and add it.");
}

$photo = $type === "parts" ? mc_photo() : "";
if ($photo !== "") {
    $values["Photo"] = $photo;
}

$source = mc_in("source", 64);
$source = preg_replace('/[^A-Za-z0-9_\-]/', "", $source);
$source = $source !== "" ? $source : "direct";

// --- 1. CSV first. This is the record of truth and it must not depend on mail(). ---
//
// One file, one header, a fixed superset of every field across the four lead types. Writing
// each type's own columns would put a fresh header above every row and produce a file no
// spreadsheet can open. A lead simply leaves the columns it does not use empty.
$dir  = mc_store_dir();
$file = $dir . "/leads.csv";

$row = [];
foreach (mc_csv_columns() as $column) {
    $row[$column] = match ($column) {
        "timestamp"  => date("c"),
        "type"       => $type,
        "source"     => $source,
        "ip"         => mc_client_ip(),
        "user_agent" => mb_substr((string) ($_SERVER["HTTP_USER_AGENT"] ?? ""), 0, 300),
        default      => $values[$column] ?? "",
    };
}

$csv_ok = false;
$handle = @fopen($file, "a");
if ($handle !== false) {
    if (flock($handle, LOCK_EX)) {
        // filesize(), not ftell(): a handle opened in append mode reports position 0 until
        // the first write, so ftell() would re-emit the header above every single row.
        clearstatcache(true, $file);
        if (filesize($file) === 0) {
            fputcsv($handle, array_keys($row), ",", '"', "\\");
        }
        $csv_ok = fputcsv($handle, array_values($row), ",", '"', "\\") !== false;
        fflush($handle);
        flock($handle, LOCK_UN);
    }
    fclose($handle);
}

// --- 2. Email second, and never fatal. ---
if (mc_filled(MC_LEAD_EMAIL)) {
    $where   = $values["Parish"] ?? $values["Location"] ?? "";
    $subject = "[MC LEAD] " . $type . " - " . ($values["Name"] ?? "") . " - " . $where;
    $body    = "New " . $type . " lead from the website.\n\n";
    foreach ($values as $label => $value) {
        $body .= str_pad($label . ":", 22) . ($value !== "" ? $value : "-") . "\n";
    }
    $body .= "\nSource: " . $source . "\nReceived: " . date("c") . "\nIP: " . mc_client_ip() . "\n";
    if (!$csv_ok) {
        $body .= "\nWARNING: this lead could not be written to leads.csv. This email is the "
            . "only copy. Check permissions on the mc-leads directory.\n";
    }
    @mail(
        MC_LEAD_EMAIL,
        // Strip anything that could break out of the Subject header.
        preg_replace('/[\r\n]+/', " ", $subject),
        $body,
        "From: " . MC_BUSINESS . " website <noreply@" . preg_replace('#^https?://#', "", MC_DOMAIN) . ">\r\n"
        . "Content-Type: text/plain; charset=utf-8\r\n"
    );
}

// --- 3. Recap for thanks.php, in the session rather than the URL. ---
if (session_status() === PHP_SESSION_NONE) {
    session_start();
}
$summary = [];
foreach ($values as $label => $value) {
    if ($value !== "" && !in_array($label, ["Coordinates", "Photo"], true)) {
        $summary[] = $label . ": " . $value;
    }
}
$_SESSION["mc_last"] = [
    "type" => $type,
    "fields" => array_filter($values, fn(string $v): bool => $v !== ""),
    "summary" => mb_substr(implode(", ", $summary), 0, 400),
];

// --- 4. POST/redirect/GET so a refresh never resubmits. ---
header("Location: /thanks.php?type=" . rawurlencode($type), true, 303);
exit;
