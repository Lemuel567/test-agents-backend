// PHP pages that open files and addresses which a visitor chooses. Almost every page also contains "../", because it includes other files.
import { cases, line } from './pairs.js';

const page = (...rows) => line('<?php', "include_once('../../config.php');", "require __DIR__ . '/../lib/db.php';", ...rows);

cases([
  {
    rule: 'ssrf', about: 'a page fetches an address that somebody typed', sure: true,
    fine: [
      { 'tools/fetch.php': page("$hosts = ['images.example.com'];", "$url = $_POST['img_url'];", "if (!in_array(parse_url($url, PHP_URL_HOST), $hosts, true)) { http_response_code(400); exit; }", 'echo strlen(file_get_contents($url));') },
      { 'tools/fetch.php': page("$page = file_get_contents('https://api.example.com/news');", 'echo strlen($page);') },
    ],
    flawed: [
      { 'tools/fetch.php': page("if (isset($_POST['img_url'])) {", "  $picture = file_get_contents($_POST['img_url']);", '  echo strlen($picture);', '}') },
      { 'tools/fetch.php': page("$ch = curl_init($_GET['url']);", 'curl_exec($ch);') },
      { 'tools/fetch.php': page("$ch = curl_init();", "curl_setopt($ch, CURLOPT_URL, $_POST['webhook']);", 'curl_exec($ch);') },
      { 'tools/fetch.php': page("function load($link) {", '  return file_get_contents($link);', '}', "echo strlen(load($_GET['link']));") },
    ],
  },
  {
    rule: 'path-traversal', about: 'a page opens a file that somebody names', sure: true,
    fine: [
      { 'files/show.php': page("$file = basename($_GET['file']);", "readfile('../uploads/' . $file);") },
      { 'files/show.php': page("$path = realpath('../uploads/' . $_GET['file']);", "if (strpos($path, realpath('../uploads')) !== 0) { exit('No'); }", 'readfile($path);') },
      { 'files/show.php': page("$file = $_GET['file'];", "if (strpos($file, '..') !== false) { exit('No'); }", "readfile('../uploads/' . $file);") },
      { 'files/show.php': page("$file = str_replace(['../', '..\\\\'], '', $_GET['file']);", "readfile('uploads/' . basename($file));") },
      { 'files/show.php': page("if (!preg_match('/^[a-z0-9]+\\.pdf$/', $_GET['file'])) { exit('No'); }", "readfile('../uploads/' . $_GET['file']);") },
      { 'files/show.php': page('function send($name) {', "  $path = realpath('../uploads/' . $name);", "  if (!$path || !str_starts_with($path, realpath('../uploads'))) return;", '  readfile($path);', '}', "send($_GET['file']);") },
    ],
    flawed: [
      { 'files/show.php': page("$file = $_GET['file'];", "readfile('../uploads/' . $file);") },
      { 'files/show.php': page("header('Content-Type: application/pdf');", "readfile(__DIR__ . '/../uploads/' . $_GET['file']);") },
      { 'files/delete.php': page("unlink('../uploads/' . $_POST['name']);", "header('Location: ../index.php');") },
      // Another function of the file is careful, this one is not.
      { 'files/show.php': page('function careful($name) {', "  $path = realpath('../uploads/' . $name);", "  return str_starts_with($path, realpath('../uploads')) ? $path : null;", '}', 'function send($name) {', "  readfile('../uploads/' . $name);", '}', "send($_GET['file']);") },
    ],
  },
]);
