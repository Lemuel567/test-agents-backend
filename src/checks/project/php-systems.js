// Whether a PHP app stands on a framework or on a system such as WordPress, which loads its files and hands them their values.

// In these, one file answers every address and the rest cannot be opened by itself.
const FRAMEWORK = /"(?:laravel\/framework|laravel\/lumen-framework|symfony\/(?:framework-bundle|symfony)|cakephp\/cakephp|yiisoft\/yii2?|codeigniter4?\/\w+|slim\/slim|laminas\/laminas-mvc|phalcon\/[\w-]+|drupal\/core[\w-]*|roots\/wordpress|johnpbloch\/wordpress\w*|mezzio\/mezzio|flightphp\/core|leafs\/leaf|typo3\/cms-core|joomla\/[\w-]+|craftcms\/cms)"/;
const WORDPRESS = /^\s*\*?\s*(?:Plugin|Theme) Name\s*:/m;

const known = new WeakMap();
export function hasFrameworkPages(project) {
  if (!known.has(project)) known.set(project, look(project));
  return known.get(project);
}

function look(project) {
  if (FRAMEWORK.test(project.packageText) || project.copied.some((c) => c.isSystem && c.label !== 'phpMyAdmin') || project.files.some((f) => f.name === 'artisan' || /^wp-(?:config|load|settings)/.test(f.name))) return true;
  // A copied stylesheet can name a theme too. A real one stands next to functions.php.
  return project.files.some((f) => (/\.php$/.test(f.name) || (f.name === 'style.css' && project.byPath.has(f.path.replace(/style\.css$/, 'functions.php')))) && WORDPRESS.test(f.text.slice(0, 2000)));
}
