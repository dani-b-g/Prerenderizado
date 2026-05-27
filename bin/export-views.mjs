#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { existsSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import * as parse5 from 'parse5';

const NAUF_DIR = 'NAUF';
const CONFIG_FILE = `${NAUF_DIR}/export-html.config.json`;
const SCHEMA_FILE = `${NAUF_DIR}/export-html.schema.json`;
const ROUTES_FILE = `${NAUF_DIR}/export-html-routes.txt`;
const SERVER_ENTRY_FILE = `${NAUF_DIR}/main.server.ts`;
const SERVER_CONFIG_FILE = `${NAUF_DIR}/app.config.server.ts`;

const EXPORT_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'nauf export-html config',
  type: 'object',
  additionalProperties: false,
  properties: {
    $schema: {
      type: 'string'
    },
    outputDir: {
      type: 'string',
      default: 'HTML'
    },
    cleanHtml: {
      type: 'boolean',
      default: true,
      description: 'When true, removes Angular runtime artifacts from the exported HTML files.'
    },
    routes: {
      type: 'array',
      items: {
        type: 'string'
      },
      default: []
    },
    parameterizedRoutes: {
      type: 'array',
      default: [],
      items: {
        type: 'object',
        additionalProperties: false,
        required: [
          'route',
          'params'
        ],
        properties: {
          route: {
            type: 'string'
          },
          params: {
            type: 'object',
            additionalProperties: {
              type: 'array',
              items: {
                type: [
                  'string',
                  'number',
                  'boolean'
                ]
              }
            }
          }
        }
      }
    }
  }
};

const commandNames = new Set(['init', 'routes', 'build', 'help']);

main().catch((error) => {
  console.error(`export-views: ${error.message}`);
  process.exitCode = 1;
});

async function main() {
  const { command, options } = parseArgs(process.argv.slice(2));

  if (command === 'help') {
    printHelp();
    return;
  }

  const workspaceRoot = process.cwd();
  const angularWorkspace = await readJson(path.join(workspaceRoot, 'angular.json'));
  const project = getAngularProject(angularWorkspace, options.project);
  const configPath = path.resolve(workspaceRoot, options.config ?? CONFIG_FILE);

  if (command === 'init') {
    await ensureAngularExportSetup(workspaceRoot, angularWorkspace, project, options);
    await initConfig(workspaceRoot, project, configPath, options);
    return;
  }

  if (!existsSync(configPath)) {
    await ensureAngularExportSetup(workspaceRoot, angularWorkspace, project, options);
    await initConfig(workspaceRoot, project, configPath, { ...options, yes: !process.stdin.isTTY });
  }

  const config = await readJson(configPath);
  const routes = expandRoutes(config);

  if (command === 'routes') {
    for (const route of routes) {
      console.log(route);
    }

    if (options.write) {
      await writeRoutesFile(workspaceRoot, routes);
      console.log(`Rutas escritas en ${ROUTES_FILE}`);
    }

    return;
  }

  await ensureAngularExportSetup(workspaceRoot, angularWorkspace, project, options);
  await writeRoutesFile(workspaceRoot, routes);
  await runAngularBuild(workspaceRoot, project.name);
  await copyHtmlOutput(workspaceRoot, project, config, routes);
}

function parseArgs(args) {
  const command = commandNames.has(args[0]) ? args.shift() : 'build';
  const options = {
    yes: false,
    force: false,
    write: false,
    config: undefined,
    project: undefined
  };

  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];

    if (arg === '--yes' || arg === '-y') {
      options.yes = true;
    } else if (arg === '--force' || arg === '-f') {
      options.force = true;
    } else if (arg === '--write') {
      options.write = true;
    } else if (arg === '--config') {
      options.config = args[++index];
    } else if (arg.startsWith('--config=')) {
      options.config = arg.slice('--config='.length);
    } else if (arg === '--project') {
      options.project = args[++index];
    } else if (arg.startsWith('--project=')) {
      options.project = arg.slice('--project='.length);
    } else {
      throw new Error(`Argumento no reconocido: ${arg}`);
    }
  }

  return { command, options };
}

async function initConfig(workspaceRoot, project, configPath, options) {
  if (existsSync(configPath) && !options.force) {
    const shouldOverwrite = options.yes
      ? false
      : await confirm(`Ya existe ${path.basename(configPath)}. Sobrescribir?`, false);

    if (!shouldOverwrite) {
      console.log(`Se conserva ${path.relative(workspaceRoot, configPath)}.`);
      return;
    }
  }

  const discoveredRoutes = await discoverRoutes(workspaceRoot, project);
  const interactive = process.stdin.isTTY && !options.yes;
  const config = {
    $schema: './export-html.schema.json',
    outputDir: 'HTML',
    cleanHtml: true,
    routes: [],
    parameterizedRoutes: []
  };

  for (const route of discoveredRoutes) {
    if (!route.params.length) {
      const include = interactive ? await confirm(`Incluir ruta ${route.route}?`, true) : true;
      if (include) {
        config.routes.push(route.route);
      }
      continue;
    }

    const params = {};
    for (const param of route.params) {
      const inferred = route.inferredParams[param] ?? [];
      const value = interactive
        ? await askList(`Valores para ${route.route} parametro ${param}`, inferred)
        : inferred;

      params[param] = value;
    }

    config.parameterizedRoutes.push({
      route: route.route,
      params
    });
  }

  await writeJson(configPath, config);
  console.log(`Configuracion generada en ${path.relative(workspaceRoot, configPath)}.`);
}

async function ensureAngularExportSetup(workspaceRoot, angularWorkspace, project, options) {
  await ensureNaufFiles(workspaceRoot);
  await ensureAngularWorkspaceConfig(workspaceRoot, angularWorkspace, project);
  await ensureTsConfig(workspaceRoot);
  await ensureDependencies(workspaceRoot, options);
}

async function ensureNaufFiles(workspaceRoot) {
  const naufRoot = path.join(workspaceRoot, NAUF_DIR);
  await fs.mkdir(naufRoot, { recursive: true });

  const schemaPath = path.join(workspaceRoot, SCHEMA_FILE);
  if (!existsSync(schemaPath)) {
    await writeJson(schemaPath, EXPORT_SCHEMA);
  }

  const serverConfigPath = path.join(workspaceRoot, SERVER_CONFIG_FILE);
  if (!existsSync(serverConfigPath)) {
    await fs.writeFile(serverConfigPath, getServerConfigSource(), 'utf8');
  }

  const serverEntryPath = path.join(workspaceRoot, SERVER_ENTRY_FILE);
  if (!existsSync(serverEntryPath)) {
    await fs.writeFile(serverEntryPath, getServerEntrySource(), 'utf8');
  }
}

async function ensureAngularWorkspaceConfig(workspaceRoot, angularWorkspace, project) {
  const buildOptions = angularWorkspace.projects?.[project.name]?.architect?.build?.options;
  if (!buildOptions) {
    throw new Error(`No se encontro architect.build.options para ${project.name}.`);
  }

  let changed = false;
  if (buildOptions.server !== SERVER_ENTRY_FILE) {
    buildOptions.server = SERVER_ENTRY_FILE;
    project.buildOptions.server = SERVER_ENTRY_FILE;
    changed = true;
  }

  const prerender = buildOptions.prerender;
  if (
    typeof prerender !== 'object'
    || prerender.routesFile !== ROUTES_FILE
    || prerender.discoverRoutes !== false
  ) {
    buildOptions.prerender = {
      routesFile: ROUTES_FILE,
      discoverRoutes: false
    };
    project.buildOptions.prerender = buildOptions.prerender;
    changed = true;
  }

  if (buildOptions.outputMode !== undefined) {
    delete buildOptions.outputMode;
    delete project.buildOptions.outputMode;
    changed = true;
  }

  if (changed) {
    await writeJson(path.join(workspaceRoot, 'angular.json'), angularWorkspace);
  }
}

async function ensureTsConfig(workspaceRoot) {
  const tsConfigPath = path.join(workspaceRoot, 'tsconfig.app.json');
  const tsConfig = await readJson(tsConfigPath);
  const files = Array.isArray(tsConfig.files) ? tsConfig.files : [];

  if (!files.includes(SERVER_ENTRY_FILE)) {
    tsConfig.files = [...files, SERVER_ENTRY_FILE];
    await writeJson(tsConfigPath, tsConfig);
  }
}

async function ensureDependencies(workspaceRoot, options) {
  const packagePath = path.join(workspaceRoot, 'package.json');
  const packageJson = await readJson(packagePath);
  const dependencies = {
    ...(packageJson.dependencies ?? {}),
    ...(packageJson.devDependencies ?? {})
  };
  const missing = ['@angular/ssr', '@angular/platform-server', 'parse5']
    .filter((dependency) => !dependencies[dependency]);

  if (!missing.length) {
    return;
  }

  const installArgs = await getInstallArgs(workspaceRoot, missing);
  const message = `Se instalaran dependencias necesarias para export-html: ${installArgs.join(', ')}. Continuar?`;
  const shouldInstall = options.yes || !process.stdin.isTTY || await confirm(message, true);

  if (!shouldInstall) {
    throw new Error(`Faltan dependencias requeridas: ${missing.join(', ')}.`);
  }

  await runPackageInstall(workspaceRoot, installArgs);
}

async function getInstallArgs(workspaceRoot, missing) {
  const args = [];

  for (const dependency of missing) {
    if (dependency === '@angular/platform-server') {
      args.push(`${dependency}@${await getAngularCoreVersion(workspaceRoot)}`);
    } else if (dependency === '@angular/ssr') {
      args.push(`${dependency}@${await getAngularCliVersion(workspaceRoot)}`);
    } else if (dependency === 'parse5') {
      args.push('parse5@^7.3.0');
    }
  }

  return args;
}

async function getAngularCoreVersion(workspaceRoot) {
  return await getInstalledPackageVersion(workspaceRoot, '@angular/core')
    ?? await getPackageRange(workspaceRoot, '@angular/core')
    ?? '^19.0.0';
}

async function getAngularCliVersion(workspaceRoot) {
  return await getInstalledPackageVersion(workspaceRoot, '@angular/cli')
    ?? await getInstalledPackageVersion(workspaceRoot, '@angular-devkit/build-angular')
    ?? await getPackageRange(workspaceRoot, '@angular/cli')
    ?? '^19.0.0';
}

async function getInstalledPackageVersion(workspaceRoot, packageName) {
  const packagePath = path.join(workspaceRoot, 'node_modules', ...packageName.split('/'), 'package.json');
  if (!existsSync(packagePath)) {
    return undefined;
  }

  return (await readJson(packagePath)).version;
}

async function getPackageRange(workspaceRoot, packageName) {
  const packageJson = await readJson(path.join(workspaceRoot, 'package.json'));
  return packageJson.dependencies?.[packageName] ?? packageJson.devDependencies?.[packageName];
}

async function runPackageInstall(workspaceRoot, installArgs) {
  const packageManager = process.platform === 'win32' ? 'npm.cmd' : 'npm';

  await new Promise((resolve, reject) => {
    const child = spawn(packageManager, ['install', ...installArgs, '--save'], {
      cwd: workspaceRoot,
      stdio: 'inherit'
    });

    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`${packageManager} install termino con codigo ${code}.`));
      }
    });
  });
}

async function discoverRoutes(workspaceRoot, project) {
  const sourceRoot = path.resolve(workspaceRoot, project.sourceRoot ?? 'src');
  const routesFile = await findRoutesFile(sourceRoot);

  if (!routesFile) {
    throw new Error('No se encontro un archivo *.routes.ts para autogenerar la configuracion.');
  }

  const source = await fs.readFile(routesFile, 'utf8');
  const routes = extractRoutePaths(source);
  const filesText = await readSourceText(sourceRoot);

  return routes.map((route) => {
    const params = getRouteParams(route);
    return {
      route,
      params,
      inferredParams: inferParamValues(route, params, filesText)
    };
  });
}

async function findRoutesFile(sourceRoot) {
  const files = await listFiles(sourceRoot);
  return files.find((file) => file.endsWith('.routes.ts')) ?? null;
}

function extractRoutePaths(source) {
  const routes = [];
  const seen = new Set();
  const routePattern = /path\s*:\s*(['"`])([^'"`]*)\1/g;
  let match;

  while ((match = routePattern.exec(source))) {
    const routePath = match[2];
    const blockStart = source.lastIndexOf('{', match.index);
    const blockEnd = source.indexOf('}', match.index);
    const block = source.slice(blockStart, blockEnd === -1 ? undefined : blockEnd);

    if (routePath === '**' || block.includes('redirectTo')) {
      continue;
    }

    const normalized = normalizeRoute(routePath);
    if (!seen.has(normalized)) {
      seen.add(normalized);
      routes.push(normalized);
    }
  }

  return routes;
}

async function readSourceText(sourceRoot) {
  const files = await listFiles(sourceRoot);
  const sourceFiles = files.filter((file) => /\.(html|ts)$/.test(file) && !file.endsWith('.spec.ts'));
  const parts = [];

  for (const file of sourceFiles) {
    parts.push(await fs.readFile(file, 'utf8'));
  }

  return parts.join('\n');
}

async function listFiles(root) {
  const result = [];
  const entries = await fs.readdir(root, { withFileTypes: true });

  for (const entry of entries) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      result.push(...await listFiles(fullPath));
    } else if (entry.isFile()) {
      result.push(fullPath);
    }
  }

  return result;
}

function inferParamValues(route, params, sourceText) {
  const inferred = {};

  for (const param of params) {
    const values = new Set();
    const propertyPattern = new RegExp(`\\b${escapeRegex(param)}\\s*:\\s*['"\`]([^'"\`]+)['"\`]`, 'g');
    collectMatches(propertyPattern, sourceText, values);

    const staticPrefix = route.split(`:${param}`)[0].replace(/^\/+|\/+$/g, '');
    const lastStaticSegment = staticPrefix.split('/').filter(Boolean).at(-1);

    if (lastStaticSegment) {
      const segment = escapeRegex(lastStaticSegment);
      const routerLinkPattern = new RegExp(`['"\`]\\/?${segment}['"\`]\\s*,\\s*['"\`]([^'"\`]+)['"\`]`, 'g');
      const urlPattern = new RegExp(`\\/${segment}\\/([^\\s'"<>/:{}]+)`, 'g');
      collectMatches(routerLinkPattern, sourceText, values);
      collectMatches(urlPattern, sourceText, values);
    }

    inferred[param] = [...values];
  }

  return inferred;
}

function collectMatches(pattern, sourceText, values) {
  let match;
  while ((match = pattern.exec(sourceText))) {
    const value = match[1].trim();
    if (value && !value.includes(':') && !value.includes('{') && !value.includes('}')) {
      values.add(value);
    }
  }
}

function expandRoutes(config) {
  const routes = new Set();

  for (const route of config.routes ?? []) {
    routes.add(normalizeRoute(route));
  }

  for (const entry of config.parameterizedRoutes ?? []) {
    const route = normalizeRoute(entry.route);
    const paramNames = getRouteParams(route);

    if (!paramNames.length) {
      routes.add(route);
      continue;
    }

    const params = entry.params ?? {};
    const valueSets = paramNames.map((param) => {
      const values = params[param] ?? [];
      if (!Array.isArray(values) || values.length === 0) {
        throw new Error(`Faltan valores para el parametro "${param}" en ${route}.`);
      }

      return values.map((value) => String(value).trim()).filter(Boolean);
    });

    for (const values of cartesian(valueSets)) {
      let expanded = route;
      paramNames.forEach((param, index) => {
        expanded = expanded.replace(`:${param}`, encodeURIComponent(values[index]));
      });
      routes.add(normalizeRoute(expanded));
    }
  }

  if (!routes.size) {
    throw new Error('No hay rutas para exportar.');
  }

  return [...routes].sort((a, b) => a.localeCompare(b));
}

function getRouteParams(route) {
  return [...route.matchAll(/:([A-Za-z0-9_]+)/g)].map((match) => match[1]);
}

function cartesian(valueSets) {
  return valueSets.reduce(
    (accumulator, values) => accumulator.flatMap((items) => values.map((value) => [...items, value])),
    [[]]
  );
}

function normalizeRoute(route) {
  const value = String(route ?? '').trim();
  if (!value || value === '/') {
    return '/';
  }

  return `/${value.replace(/^\/+|\/+$/g, '')}`;
}

async function writeRoutesFile(workspaceRoot, routes) {
  await fs.writeFile(path.join(workspaceRoot, ROUTES_FILE), `${routes.join('\n')}\n`, 'utf8');
}

async function runAngularBuild(workspaceRoot, projectName) {
  const ngBin = path.join(workspaceRoot, 'node_modules', '@angular', 'cli', 'bin', 'ng.js');

  if (!existsSync(ngBin)) {
    throw new Error('No se encontro Angular CLI local en node_modules.');
  }

  await new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [ngBin, 'build', projectName, '--configuration', 'production'], {
      cwd: workspaceRoot,
      stdio: 'inherit'
    });

    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`ng build termino con codigo ${code}.`));
      }
    });
  });
}

async function copyHtmlOutput(workspaceRoot, project, config, routes) {
  const browserOutput = getBrowserOutputPath(workspaceRoot, project);
  const outputRoot = path.resolve(workspaceRoot, config.outputDir ?? 'HTML');
  const cleanHtml = config.cleanHtml !== false;
  assertInsideWorkspace(workspaceRoot, outputRoot);

  await fs.rm(outputRoot, { recursive: true, force: true });

  const missingRoutes = [];
  for (const route of routes) {
    const source = getNestedRouteHtmlPath(browserOutput, route);
    const destination = getFlatRouteHtmlPath(outputRoot, route);

    if (!existsSync(source)) {
      missingRoutes.push(route);
      continue;
    }

    await fs.mkdir(path.dirname(destination), { recursive: true });
    const html = await fs.readFile(source, 'utf8');
    const output = cleanHtml ? cleanAngularHtml(html) : html;
    await fs.writeFile(destination, output, 'utf8');
  }

  if (missingRoutes.length) {
    throw new Error(`No se encontraron HTML prerenderizados para: ${missingRoutes.join(', ')}`);
  }

  const suffix = cleanHtml ? ' limpio' : '';
  console.log(`HTML${suffix} exportado en ${path.relative(workspaceRoot, outputRoot)} (${routes.length} rutas).`);
}

function cleanAngularHtml(html) {
  const document = parse5.parse(html);
  cleanNode(document);
  return `${parse5.serialize(document).trim()}\n`;
}

function cleanNode(node) {
  if (!node.childNodes) {
    cleanAttributes(node);
    return;
  }

  const cleanedChildren = [];
  for (const child of node.childNodes) {
    if (shouldRemoveNode(child)) {
      continue;
    }

    cleanNode(child);

    if (shouldUnwrapNode(child)) {
      cleanedChildren.push(...child.childNodes);
    } else {
      cleanedChildren.push(child);
    }
  }

  node.childNodes = cleanedChildren;
  cleanStyleContent(node);
  cleanAttributes(node);
}

function cleanAttributes(node) {
  if (!node.attrs) {
    return;
  }

  node.attrs = node.attrs.filter((attr) => !isAngularAttribute(attr) && !isEmptyClassAttribute(attr));
}

function shouldRemoveNode(node) {
  if (node.nodeName === '#comment') {
    return true;
  }

  if (node.tagName === 'router-outlet') {
    return true;
  }

  if (node.tagName === 'script') {
    return isAngularScript(node);
  }

  if (node.tagName === 'link') {
    return isAngularAssetLink(node);
  }

  return false;
}

function shouldUnwrapNode(node) {
  return node.tagName === 'ng-component' || /^app-/.test(node.tagName ?? '');
}

function isAngularAttribute(attr) {
  const name = attr.name.toLowerCase();

  return name === 'ng-version'
    || name === 'ng-server-context'
    || name === 'ng-app-id'
    || name === 'ngh'
    || name === 'data-beasties-container'
    || name.startsWith('ng-reflect-')
    || name.startsWith('_ngcontent-')
    || name.startsWith('_nghost-')
    || name === 'routerlink'
    || name === 'routerlinkactive'
    || name === 'routerlinkactiveoptions';
}

function isEmptyClassAttribute(attr) {
  return attr.name.toLowerCase() === 'class' && !attr.value.trim();
}

function cleanStyleContent(node) {
  if (node.tagName !== 'style' || !node.childNodes) {
    return;
  }

  for (const child of node.childNodes) {
    if (child.nodeName === '#text') {
      child.value = cleanAngularCss(child.value);
    }
  }
}

function cleanAngularCss(css) {
  return css
    .replace(/\[_ngcontent-[^\]]+\]/g, '')
    .replace(/\[_nghost-[^\]]+\]/g, 'body')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,{>+~:])/g, '$1')
    .replace(/([,{>+~:])\s+/g, '$1')
    .trim();
}

function isAngularScript(node) {
  const id = getAttribute(node, 'id');
  const src = getAttribute(node, 'src');
  const type = getAttribute(node, 'type');

  if (id?.startsWith('ng-')) {
    return true;
  }

  if (src) {
    return isAngularBundlePath(src);
  }

  return type === 'module';
}

function isAngularAssetLink(node) {
  const rel = getAttribute(node, 'rel');
  const href = getAttribute(node, 'href');

  return rel === 'modulepreload'
    || (rel === 'preload' && href !== undefined && isAngularBundlePath(href))
    || (rel === 'stylesheet' && href !== undefined && isAngularStylesheetPath(href));
}

function isAngularBundlePath(value) {
  const filename = value.split('/').pop() ?? value;
  return /^(main|polyfills|runtime|scripts|chunk)-.+\.js$/.test(filename);
}

function isAngularStylesheetPath(value) {
  const filename = value.split('/').pop() ?? value;
  return /^styles-.+\.css$/.test(filename);
}

function getAttribute(node, name) {
  return node.attrs?.find((attr) => attr.name.toLowerCase() === name)?.value;
}

function getBrowserOutputPath(workspaceRoot, project) {
  const outputPath = project.buildOptions.outputPath;

  if (typeof outputPath === 'string') {
    return path.resolve(workspaceRoot, outputPath, 'browser');
  }

  const base = outputPath?.base;
  if (!base) {
    throw new Error('No se pudo resolver outputPath del build Angular.');
  }

  return path.resolve(workspaceRoot, base, outputPath.browser ?? 'browser');
}

function getNestedRouteHtmlPath(basePath, route) {
  const normalized = normalizeRoute(route);
  if (normalized === '/') {
    return path.join(basePath, 'index.html');
  }

  return path.join(basePath, ...normalized.slice(1).split('/'), 'index.html');
}

function getFlatRouteHtmlPath(basePath, route) {
  const normalized = normalizeRoute(route);
  if (normalized === '/') {
    return path.join(basePath, 'index.html');
  }

  const filename = `${normalized
    .slice(1)
    .split('/')
    .map(toSafeFilenameSegment)
    .join('_')}_index.html`;

  return path.join(basePath, filename);
}

function toSafeFilenameSegment(segment) {
  let value = segment;

  try {
    value = decodeURIComponent(segment);
  } catch {
    value = segment;
  }

  return value
    .trim()
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    || 'route';
}

function assertInsideWorkspace(workspaceRoot, targetPath) {
  const relative = path.relative(workspaceRoot, targetPath);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`El directorio de salida debe estar dentro del proyecto: ${targetPath}`);
  }
}

function getAngularProject(workspace, preferredName) {
  const projects = workspace.projects ?? {};
  const name = preferredName
    ?? workspace.defaultProject
    ?? Object.keys(projects).find((key) => projects[key]?.projectType === 'application')
    ?? Object.keys(projects)[0];

  if (!name || !projects[name]) {
    throw new Error('No se encontro un proyecto Angular en angular.json.');
  }

  const project = projects[name];
  const buildOptions = project.architect?.build?.options;

  if (!buildOptions) {
    throw new Error(`El proyecto ${name} no tiene architect.build.options.`);
  }

  return {
    name,
    sourceRoot: project.sourceRoot,
    buildOptions
  };
}

async function confirm(question, defaultValue) {
  const suffix = defaultValue ? '[Y/n]' : '[y/N]';
  const answer = (await prompt(`${question} ${suffix} `)).trim().toLowerCase();

  if (!answer) {
    return defaultValue;
  }

  return answer === 'y' || answer === 'yes' || answer === 's' || answer === 'si';
}

async function askList(question, defaultValues) {
  const defaults = defaultValues.length ? ` [${defaultValues.join(', ')}]` : '';
  const answer = (await prompt(`${question}${defaults}: `)).trim();
  const values = answer ? answer.split(',').map((value) => value.trim()).filter(Boolean) : defaultValues;
  return [...new Set(values)];
}

async function prompt(question) {
  const readline = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return await readline.question(question);
  } finally {
    readline.close();
  }
}

async function readJson(filePath) {
  return JSON.parse(stripJsonComments(await fs.readFile(filePath, 'utf8')));
}

async function writeJson(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function stripJsonComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

function getServerConfigSource() {
  return `import { ApplicationConfig, mergeApplicationConfig } from '@angular/core';
import { provideServerRendering } from '@angular/platform-server';

import { appConfig } from '../src/app/app.config';

const serverConfig: ApplicationConfig = {
  providers: [provideServerRendering()]
};

export const config = mergeApplicationConfig(appConfig, serverConfig);
`;
}

function getServerEntrySource() {
  return `import { BootstrapContext, bootstrapApplication } from '@angular/platform-browser';

import { AppComponent } from '../src/app/app.component';
import { config } from './app.config.server';

const bootstrap = (context: BootstrapContext) => bootstrapApplication(AppComponent, config, context);

export default bootstrap;
`;
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function printHelp() {
  console.log(`export-views

Uso:
  export-views init [--force] [--yes]
  export-views routes [--write]
  export-views build
  export-views

Opciones:
  --project <nombre>  Proyecto Angular a construir.
  --config <ruta>     Configuracion JSON. Por defecto: ${CONFIG_FILE}
  --force             Sobrescribe la config al inicializar.
  --yes               Inicializa sin preguntas usando valores inferidos.
`);
}
