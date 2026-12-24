// Packages that build, test, tidy or install an app. Many apps list them with the packages they really need,
// but the running app does without them, so nobody who uses it can reach their problems.
import { imported, importedPython } from './imported.js';

const names = (...parts) => new RegExp(`^(?:${parts.join('|')})$`);

// These are tools wherever they turn up, also when a package that the app needs brings them in.
const ALWAYS = names(
  '@types/.+', '@?eslint(?:[-/].+)?', '@eslint-community/.+', '@typescript-eslint/.+', 'typescript-eslint', 'tslint(?:-.+)?', 'stylelint(?:-.+)?', 'jshint', 'prettier-.+',
  '@?jest(?:[-/].+)?', 'ts-jest', 'mocha(?:-.+)?', 'nyc', 'c8', 'karma(?:-.+)?', 'jasmine(?:-.+)?', 'protractor', 'cypress(?:-.+)?', '@cypress/(?!request).+', '@?vitest(?:/.+)?', '@testing-library/.+', 'enzyme(?:-.+)?', '@playwright/test', 'ava', 'tap', 'tape', 'chai(?:-.+)?', 'sinon(?:-.+)?', 'supertest', 'nock',
  '@babel/(?:cli|core|node|register|generator|traverse|template|helpers|(?:eslint|helper|plugin|preset)-.+)', 'babel-(?:cli|core|eslint|jest|loader|register|traverse|generator|template|helper-.+|plugin-.+|preset-.+)',
  'webpack', 'webpack-(?:bundle-analyzer|cli|dev-middleware|dev-server|hot-middleware|log|manifest-plugin|merge|node-externals|sources)', '@webpack-cli/.+', '@webassemblyjs/.+', '.+-webpack-plugin', '@svgr/.+', 'workbox-(?:build|cli)',
  '(?:awesome-typescript|babel|cache|coffee|css|esbuild|eslint|exports|expose|file|html|image-webpack|imports|less|postcss|raw|resolve-url|sass|source-map|style|stylus|svg|svelte|swc|thread|ts|url|val|vue|vue-style|worker)-loader',
  'react-(?:scripts|dev-utils|app-rewired|error-overlay)', 'customize-cra', '@craco/.+', '@vue/(?:cli|babel)-.+', '@angular/(?:build|cli|compiler-cli|language-service)', '@angular-devkit/.+', '@schematics/.+', '@ngtools/.+', '@nestjs/(?:cli|schematics|testing)', '@nuxt/(?:cli|devtools.*)', '@?storybook(?:/.+)?', '@docusaurus/(?!preset-|theme-).+',
  '@react-native-community/cli.*', '@react-native/(?:babel-.+|codegen|community-cli-plugin|debugger-.+|dev-middleware|eslint-.+|gradle-plugin|metro-.+)', 'metro(?:-.+)?', '@expo/(?!html-elements|metro-runtime|react-native-|server|ui$|vector-icons|websql).+', 'expo-cli', 'eas-cli',
  'husky', 'lint-staged', '@?commitlint(?:/.+)?', 'commitizen', 'cz-.+', '@?semantic-release(?:/.+)?', 'standard-version', 'conventional-.+', 'release-it', '@?lerna(?:/.+)?', '@changesets/.+', '@?nx(?:/.+)?', '@nrwl/.+', 'turbo', '@turbo/.+',
  'nodemon', 'concurrently', 'npm-run-all2?', 'ts-node-dev', 'gulp(?:-.+)?', 'grunt(?:-.+)?', 'bower', 'browser-sync', 'live-server', 'gh-pages', 'patch-package',
  '@bazel/.+', 'google-closure-compiler(?:-.+)?', 'node-gyp', '(?:@mapbox/)?node-pre-gyp', 'prebuild(?:-install|ify)?', 'cmake-js',
);
// These can also be a real part of an app, so they only count when the app lists them itself and its code does not use them.
const WHEN_UNUSED = names(
  'typescript', 'ts-node', 'tsx', 'tsup', 'tsc-.+', 'tsconfig-.+', 'vite(?:-.+)?', '@vitejs/.+', '@?rollup(?:[-/].+)?', '@?parcel(?:[-/].+)?', 'esbuild(?:-.+)?', '@swc/(?:cli|core|jest|register)',
  'postcss(?:-.+)?', 'autoprefixer', 'cssnano(?:-.+)?', '@?tailwindcss(?:[-/].+)?', 'purgecss', '@fullhuman/.+', 'node-sass', 'sass', 'sass-embedded', 'less', 'stylus', 'prettier', 'terser', 'uglify-(?:es|js)', 'clean-css-cli', 'html-minifier(?:-terser)?',
  'rimraf', 'copyfiles', 'cpx2?', 'cpy-cli', 'del-cli', 'shx', 'cross-env', 'env-cmd', 'dotenv-cli', 'npm', 'yarn', 'pnpm', 'npm-check-updates', 'check-side-effects', 'snyk', '@cyclonedx/.+', 'source-map-explorer', 'typedoc', 'jsdoc',
  'serverless(?:-.+)?', 'prisma', 'drizzle-kit', 'sequelize-cli', 'react-email', '@?vuepress(?:/.+)?', 'vitepress', '@11ty/eleventy', 'gatsby-cli', '@graphql-codegen/.+', 'openapi-typescript', 'swagger-cli',
);
const PYTHON = names(
  'autopep8', 'bandit', 'black', 'build', 'coverage', 'flake8(?:-.+)?', 'flit(?:-core)?', 'hatch(?:ling)?', 'isort', 'mkdocs(?:-.+)?', 'mypy(?:-extensions)?', 'nose2?', 'nox', 'pip', 'pip-audit', 'pip-tools', 'pipenv', 'poetry(?:-core)?', 'pre-commit',
  'pycodestyle', 'pyflakes', 'pylint(?:-.+)?', 'pyright', 'pytest(?:-.+)?', 'ruff', 'safety', 'setuptools', 'sphinx(?:-.+|content-.+)?', 'tox', 'twine', 'types-.+', 'uv', 'virtualenv', 'wheel', 'yapf',
);

// What an app does with an npm package on its list: 'needed', 'tool', or 'used' for a tool that the running app uses, like one that tidies the code of visitors.
// isDev: whether it is on the list for development. A package there is still needed when the code of a page takes it in.
export function useOf(name, isDev, project) {
  const isRunning = imported(project).running.has(name);
  if (ALWAYS.test(name) || WHEN_UNUSED.test(name)) return isRunning && !isDev ? 'used' : 'tool';
  return isRunning || !isDev ? 'needed' : 'tool';
}
export const isAlwaysTool = (name) => ALWAYS.test(name);
export const isPythonTool = (name, project) => PYTHON.test(name) && !importedPython(project).has(name.replace(/-/g, '_'));
