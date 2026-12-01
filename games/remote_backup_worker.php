<?php
/**
 * Remote Source Code Backup Worker for /var/www/fairystar
 * 
 * Streams a structured, verified ZIP archive of the application source code
 * directly to authorized clients (e.g. Google Colab) with zero persistence.
 * 
 * Excludes sensitive credentials (config.php, .env, private keys), dependency
 * folders (vendor, node_modules), temporary files, logs, and customer uploads.
 */

error_reporting(0);
ini_set('display_errors', '0');
@set_time_limit(600); // 10 minutes timeout for large source trees
ini_set('memory_limit', '512M');

// 1. Authentication Configuration
$AUTH_TOKEN = '__BACKUP_SECRET_TOKEN__';

$requestToken = $_SERVER['HTTP_X_BACKUP_TOKEN'] ?? ($_POST['token'] ?? ($_GET['token'] ?? ''));
if (empty($requestToken) || !hash_equals($AUTH_TOKEN, (string)$requestToken)) {
    http_response_code(403);
    header('Content-Type: application/json');
    echo json_encode(['ok' => false, 'error' => 'Unauthorized: Invalid or missing backup token']);
    exit;
}

// 2. Source Directory
$sourceDir = '/var/www/fairystar';
if (!is_dir($sourceDir)) {
    // Fallback if hosted in alternate path
    $sourceDir = dirname(__DIR__);
}
$sourceDir = realpath($sourceDir);

// 3. Exclusions Configuration
$excludedDirNames = [
    '.git',
    '.svn',
    'vendor',
    'node_modules',
    'cache',
    '.cache',
    'storage/logs',
    'storage/cache',
    'storage/framework/cache',
    'storage/framework/sessions',
    'storage/framework/views',
    'uploads',
    'assets/uploads',
    'assets/profiles',
    'backups',
    'reports',
    '__pycache__',
    '.idea',
    '.vscode'
];

$excludedFilePatterns = [
    // Database credentials & environment secrets
    '/^config\.php$/i',
    '/^config\.inc\.php$/i',
    '/^\.env(\..+)?$/i',
    '/\.key$/i',
    '/\.pem$/i',
    '/\.crt$/i',
    '/\.p12$/i',
    '/\.pkcs12$/i',
    '/id_rsa/i',
    '/service-account.*\.json$/i',
    '/google-services\.json$/i',
    // Logs & Temporary files
    '/\.log$/i',
    '/\.tmp$/i',
    '/\.bak$/i',
    '/^\.DS_Store$/i',
    '/^Thumbs\.db$/i',
    '/\.pyc$/i',
    '/\.swp$/i',
    '/core\.\d+$/i'
];

/**
 * Check if a relative directory path should be excluded
 */
function shouldExcludeDir($relPath, $dirName, $excludedDirNames) {
    $normRel = str_replace('\\', '/', trim($relPath, '/\\'));
    foreach ($excludedDirNames as $ex) {
        if ($dirName === $ex || $normRel === $ex || strpos($normRel, $ex . '/') === 0 || strpos($normRel, '/' . $ex . '/') !== false || substr($normRel, -strlen('/' . $ex)) === '/' . $ex) {
            return true;
        }
    }
    return false;
}

/**
 * Check if a file should be excluded
 */
function shouldExcludeFile($fileName, $relPath, $excludedFilePatterns, $excludedDirNames) {
    foreach ($excludedFilePatterns as $pat) {
        if (preg_match($pat, $fileName)) {
            return true;
        }
    }
    return false;
}

// 4. Inspect Source & Collect Files
$fileList = [];
$manifestEntries = [];

$it = new RecursiveIteratorIterator(
    new RecursiveCallbackFilterIterator(
        new RecursiveDirectoryIterator($sourceDir, RecursiveDirectoryIterator::SKIP_DOTS | RecursiveDirectoryIterator::FOLLOW_SYMLINKS),
        function ($current, $key, $iterator) use ($sourceDir, $excludedDirNames) {
            if ($current->isDir()) {
                $dirName = $current->getFilename();
                $rel = substr($current->getPathname(), strlen($sourceDir));
                return !shouldExcludeDir($rel, $dirName, $excludedDirNames);
            }
            return true;
        }
    ),
    RecursiveIteratorIterator::LEAVES_ONLY
);

$totalUncompressedBytes = 0;

foreach ($it as $file) {
    if (!$file->isFile()) continue;
    $fileName = $file->getFilename();
    $fullPath = $file->getPathname();
    $relPath = ltrim(substr($fullPath, strlen($sourceDir)), '/\\');
    $relPath = str_replace('\\', '/', $relPath);

    if (shouldExcludeFile($fileName, $relPath, $excludedFilePatterns, $excludedDirNames)) {
        continue;
    }

    $size = $file->getSize();
    $mtime = $file->getMTime();
    $sha256 = hash_file('sha256', $fullPath);

    $fileList[] = [
        'full' => $fullPath,
        'rel' => $relPath,
        'size' => $size
    ];

    $manifestEntries[] = [
        'path' => $relPath,
        'size' => $size,
        'sha256' => $sha256,
        'modified_at' => date('Y-m-d H:i:s', $mtime)
    ];

    $totalUncompressedBytes += $size;
}

// 5. Build Manifest JSON
$manifestData = [
    'application' => 'fairystar',
    'source_directory' => $sourceDir,
    'backup_created_at' => date('Y-m-d H:i:s'),
    'backup_timestamp' => time(),
    'php_version' => PHP_VERSION,
    'total_files' => count($fileList),
    'total_uncompressed_bytes' => $totalUncompressedBytes,
    'exclusions_applied' => [
        'directories' => $excludedDirNames,
        'file_patterns' => $excludedFilePatterns
    ],
    'files' => $manifestEntries
];
$manifestJson = json_encode($manifestData, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);

// 6. Generate ZIP Archive in Temporary Directory
$tempZipPath = sys_get_temp_dir() . '/fairystar_src_backup_' . time() . '_' . mt_rand(1000, 9999) . '.zip';

// Register shutdown function to guarantee remote cleanup of temporary zip
register_shutdown_function(function () use (&$tempZipPath) {
    if (!empty($tempZipPath) && file_exists($tempZipPath)) {
        @unlink($tempZipPath);
    }
});

$zip = new ZipArchive();
if ($zip->open($tempZipPath, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
    http_response_code(500);
    header('Content-Type: application/json');
    echo json_encode(['ok' => false, 'error' => 'Failed to initialize temporary zip archive']);
    exit;
}

// Add backup manifest to root of archive
$zip->addFromString('backup_manifest.json', $manifestJson);

// Add application files preserving exact folder hierarchy
foreach ($fileList as $item) {
    $zip->addFile($item['full'], $item['rel']);
}
$zip->close();

if (!file_exists($tempZipPath)) {
    http_response_code(500);
    header('Content-Type: application/json');
    echo json_encode(['ok' => false, 'error' => 'ZIP file creation failed']);
    exit;
}

$zipSize = filesize($tempZipPath);
$zipSha256 = hash_file('sha256', $tempZipPath);
$downloadFilename = 'fairystar_source_backup_' . date('Ymd_His') . '.zip';

// 7. Stream Archive with Headers
if (ob_get_level()) {
    ob_end_clean();
}

header('Content-Type: application/zip');
header('Content-Disposition: attachment; filename="' . $downloadFilename . '"');
header('Content-Length: ' . $zipSize);
header('X-Backup-Checksum: ' . $zipSha256);
header('X-Backup-Files-Count: ' . count($fileList));
header('X-Backup-Uncompressed-Bytes: ' . $totalUncompressedBytes);
header('Cache-Control: no-cache, no-store, must-revalidate');
header('Pragma: no-cache');
header('Expires: 0');

// Stream file in 64KB chunks
$fp = fopen($tempZipPath, 'rb');
if ($fp) {
    while (!feof($fp)) {
        echo fread($fp, 65536);
        flush();
    }
    fclose($fp);
}

// Cleanup temporary zip file
@unlink($tempZipPath);
exit;
