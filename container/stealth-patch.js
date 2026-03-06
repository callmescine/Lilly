#!/usr/bin/env node
/**
 * Patches agent-browser's browser.js to inject stealth evasions into every browser context.
 * Run during container build after `npm install -g agent-browser`.
 *
 * Approach: After every `context.setDefaultTimeout(getDefaultTimeout())` line,
 * inject `await applyStealthScripts(context)` which adds init scripts that
 * defeat common bot detection (navigator.webdriver, plugins, languages, etc.)
 */

const fs = require('fs');
const path = require('path');

// Find agent-browser's browser.js
const modulePath = path.join(
  require('child_process').execSync('npm root -g').toString().trim(),
  'agent-browser', 'dist', 'browser.js'
);

console.log(`Patching: ${modulePath}`);

let code = fs.readFileSync(modulePath, 'utf8');

// 1. Add the stealth helper function after the imports (after the first export function)
const stealthFn = `
/**
 * Stealth evasion scripts — injected by NanoClaw stealth-patch.
 * Defeats navigator.webdriver, missing plugins, broken permissions API, etc.
 */
async function applyStealthScripts(context) {
    await context.addInitScript(() => {
        // Hide webdriver flag
        Object.defineProperty(navigator, 'webdriver', { get: () => false });

        // Fake plugins array (Chrome normally has PDF plugins)
        Object.defineProperty(navigator, 'plugins', {
            get: () => {
                const plugins = [
                    { name: 'Chrome PDF Plugin', filename: 'internal-pdf-viewer', description: 'Portable Document Format' },
                    { name: 'Chrome PDF Viewer', filename: 'mhjfbmdgcfjbbpaeojofohoefgiehjai', description: '' },
                    { name: 'Native Client', filename: 'internal-nacl-plugin', description: '' },
                ];
                plugins.refresh = () => {};
                return plugins;
            }
        });

        // Fake mimeTypes
        Object.defineProperty(navigator, 'mimeTypes', {
            get: () => {
                const mimes = [
                    { type: 'application/pdf', suffixes: 'pdf', description: 'Portable Document Format', enabledPlugin: navigator.plugins[0] },
                ];
                mimes.refresh = () => {};
                return mimes;
            }
        });

        // Fix languages (headless often has empty array)
        Object.defineProperty(navigator, 'languages', {
            get: () => ['en-US', 'en']
        });

        // Fix permissions API (headless returns 'denied' for notifications)
        const originalQuery = window.Notification
            ? window.Notification.permission
            : null;
        if (navigator.permissions) {
            const origQuery = navigator.permissions.query;
            navigator.permissions.query = (parameters) => {
                if (parameters.name === 'notifications') {
                    return Promise.resolve({ state: Notification.permission });
                }
                return origQuery.call(navigator.permissions, parameters);
            };
        }

        // Fix chrome runtime (missing in headless)
        if (!window.chrome) {
            window.chrome = {};
        }
        if (!window.chrome.runtime) {
            window.chrome.runtime = {
                connect: () => {},
                sendMessage: () => {},
                onMessage: { addListener: () => {}, removeListener: () => {} },
                onConnect: { addListener: () => {}, removeListener: () => {} },
            };
        }

        // Fix broken iframe contentWindow access detection
        // Bot detectors check if iframes have proper contentWindow
        const origCreateElement = document.createElement.bind(document);
        document.createElement = function(tagName, options) {
            const el = origCreateElement(tagName, options);
            if (tagName.toLowerCase() === 'iframe') {
                Object.defineProperty(el, 'contentWindow', {
                    get: function() {
                        return this.contentWindow;
                    }.bind(el),
                    configurable: true,
                });
            }
            return el;
        };

        // Spoof WebGL vendor/renderer (headless has generic values)
        const getParameterProto = WebGLRenderingContext.prototype.getParameter;
        WebGLRenderingContext.prototype.getParameter = function(parameter) {
            if (parameter === 37445) return 'Google Inc. (Intel)';
            if (parameter === 37446) return 'ANGLE (Intel, Intel(R) UHD Graphics, OpenGL 4.1)';
            return getParameterProto.call(this, parameter);
        };
        if (typeof WebGL2RenderingContext !== 'undefined') {
            const getParameter2Proto = WebGL2RenderingContext.prototype.getParameter;
            WebGL2RenderingContext.prototype.getParameter = function(parameter) {
                if (parameter === 37445) return 'Google Inc. (Intel)';
                if (parameter === 37446) return 'ANGLE (Intel, Intel(R) UHD Graphics, OpenGL 4.1)';
                return getParameter2Proto.call(this, parameter);
            };
        }

        // Fix connection.rtt (headless returns 0)
        if (navigator.connection) {
            Object.defineProperty(navigator.connection, 'rtt', { get: () => 50 });
        }

        // Prevent detecting automation via stack traces
        // Some detectors look for 'puppeteer' or 'playwright' in error stacks
        const origToString = Error.prototype.toString;
        Error.prototype.toString = function() {
            return origToString.call(this).replace(/playwright|puppeteer|headless/gi, '');
        };
    });
}
`;

// Insert the stealth function after the getDefaultTimeout export
const insertAfter = 'export function getDefaultTimeout() {';
const insertIdx = code.indexOf(insertAfter);
if (insertIdx === -1) {
    console.error('ERROR: Could not find getDefaultTimeout function');
    process.exit(1);
}
// Find the closing brace of getDefaultTimeout
const fnEnd = code.indexOf('\n}', insertIdx);
code = code.slice(0, fnEnd + 2) + '\n' + stealthFn + code.slice(fnEnd + 2);

// 2. After every `context.setDefaultTimeout(getDefaultTimeout())`, inject stealth
const target = 'context.setDefaultTimeout(getDefaultTimeout());';
const replacement = `context.setDefaultTimeout(getDefaultTimeout());\n        await applyStealthScripts(context);`;

const count = (code.match(new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length;
code = code.replace(new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), replacement);

console.log(`Injected stealth scripts at ${count} context creation point(s)`);

fs.writeFileSync(modulePath, code, 'utf8');
console.log('Stealth patch applied successfully');
