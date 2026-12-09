// ==UserScript==
// @name         TP-Link Archer – client names next to MAC addresses
// @namespace    local.tplink.clientnames
// @version      1.0.0
// @description  Remembers client names from the tables where the router shows them (Network Map, Access Control, Parental Controls) and fills them in where only a MAC address is visible – mainly Advanced > Wireless > Statistics. Draws a proportional bar under each packet count.
// @match        http://192.168.0.1/*
// @match        http://tplinkwifi.net/*
// @run-at       document-idle
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_registerMenuCommand
// ==/UserScript==

(function () {
    'use strict';

    const STORE_KEY = 'tplink-client-names';
    const MAC_RE = /\b(?:[0-9A-Fa-f]{2}[-:]){5}[0-9A-Fa-f]{2}\b/;
    const IP_RE = /\b(?:\d{1,3}\.){3}\d{1,3}\b/;
    const NUM_RE = /^([\d.,]+)\s*([KMGT])?$/i;
    const NAME_KEYS = new Set(['name', 'hostname', 'devicename', 'device_name', 'clientname', 'client_name']);
    const MAC_KEYS = new Set(['mac', 'macaddr', 'macaddress', 'mac_addr']);
    const BAR_KEYS = new Set(['rxpkts', 'txpkts', 'rxbytes', 'txbytes']);
    const SUFFIX = { K: 1e3, M: 1e6, G: 1e9, T: 1e12 };
    const EMPTY_RE = /^(?:--+|—|-)?$/;

    const hasGM = typeof GM_getValue === 'function' && typeof GM_setValue === 'function';

    function readStore() {
        try {
            const raw = hasGM ? GM_getValue(STORE_KEY, '') : localStorage.getItem(STORE_KEY);
            if (!raw) {
                return {};
            }
            const parsed = JSON.parse(raw);
            return parsed && parsed.devices ? parsed.devices : {};
        } catch (e) {
            return {};
        }
    }

    function writeStore(devices) {
        const raw = JSON.stringify({ v: 1, devices: devices });
        try {
            if (hasGM) {
                GM_setValue(STORE_KEY, raw);
            } else {
                localStorage.setItem(STORE_KEY, raw);
            }
        } catch (e) {
            console.warn('[tplink-names] could not save', e);
        }
    }

    function normMac(text) {
        const hex = String(text || '').replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
        return hex.length === 12 ? hex : null;
    }

    function prettyMac(mac) {
        return mac.match(/.{2}/g).join('-');
    }

    function parseAmount(text) {
        const m = String(text || '').trim().match(NUM_RE);
        if (!m) {
            return null;
        }
        const value = parseFloat(m[1].replace(/,/g, ''));
        if (!isFinite(value)) {
            return null;
        }
        return value * (m[2] ? SUFFIX[m[2].toUpperCase()] : 1);
    }

    function cellText(td) {
        return (td.dataset.tplcnMac || td.textContent).trim();
    }

    // ---- collecting: walk every row and remember the MAC → name pairs ----

    function harvest(devices) {
        let changed = false;

        document.querySelectorAll('tr').forEach(function (tr) {
            let mac = null;
            let ip = null;
            let name = null;

            // Parental Controls > Add: the MAC sits in the row attribute, without separators.
            const rowAttr = tr.getAttribute('name');
            if (rowAttr && /^[0-9A-Fa-f]{12}$/.test(rowAttr)) {
                mac = rowAttr.toUpperCase();
            }

            tr.querySelectorAll('td').forEach(function (td) {
                const key = (td.getAttribute('name') || '').toLowerCase();
                const value = cellText(td);

                if (!mac) {
                    const m = value.match(MAC_RE);
                    if (m) {
                        mac = normMac(m[0]);
                    }
                }
                if (!ip) {
                    const m = value.match(IP_RE);
                    if (m) {
                        ip = m[0];
                    }
                }
                if (!name && NAME_KEYS.has(key) && !EMPTY_RE.test(value)) {
                    name = value;
                }
            });

            if (!name) {
                // Parental Controls > Add: the name lives in span.name and its title holds the
                // full value (the cell text is truncated and the profile badge is glued to it).
                const span = tr.querySelector('span.name');
                if (span) {
                    const value = (span.getAttribute('title') || span.textContent || '').trim();
                    if (!EMPTY_RE.test(value)) {
                        name = value;
                    }
                }
            }

            if (!mac || !name) {
                return;
            }

            const prev = devices[mac];
            if (prev && prev.n === name && prev.ip === (ip || prev.ip)) {
                return;
            }
            devices[mac] = { n: name, ip: ip || (prev && prev.ip) || null, t: Date.now() };
            changed = true;
        });

        return changed;
    }

    // ---- filling the tables in ----

    function gridHostOf(headerTr) {
        let node = headerTr.parentElement;
        while (node && !node.querySelector('tbody.grid-content-data')) {
            node = node.parentElement;
        }
        return node;
    }

    function columnIndexes(ths, keys) {
        const found = [];
        ths.forEach(function (th, i) {
            if (keys.has((th.getAttribute('name') || '').toLowerCase())) {
                found.push(i);
            }
        });
        return found;
    }

    function bodyRows(host) {
        return Array.prototype.slice.call(host.querySelectorAll('tbody.grid-content-data > tr'));
    }

    function cellsOf(tr) {
        return Array.prototype.slice.call(tr.children).filter(function (el) {
            return el.tagName === 'TD';
        });
    }

    // Writes the name inside the MAC cell so that no column has to be added – the grid
    // sits in a fixed-width container and an extra column throws the whole table off.
    function fillNames(host, macIdx, devices) {
        bodyRows(host).forEach(function (tr) {
            const cell = cellsOf(tr)[macIdx];
            if (!cell) {
                return;
            }
            const box = cell.querySelector('.content') || cell;
            if (!cell.dataset.tplcnMac) {
                const raw = box.textContent.trim();
                if (!MAC_RE.test(raw)) {
                    return;
                }
                cell.dataset.tplcnMac = raw;
            }

            const record = devices[normMac(cell.dataset.tplcnMac)];
            if (!record) {
                return;
            }
            if (box.dataset.tplcnShown === record.n) {
                return;
            }

            box.textContent = '';
            const nameEl = document.createElement('div');
            nameEl.className = 'tplcn-name';
            nameEl.textContent = record.n;
            const macEl = document.createElement('div');
            macEl.className = 'tplcn-mac';
            macEl.textContent = cell.dataset.tplcnMac;
            box.appendChild(nameEl);
            box.appendChild(macEl);
            box.dataset.tplcnShown = record.n;
            cell.title = record.n + (record.ip ? '  ·  ' + record.ip : '');
        });
    }

    // Draws a bar under the number; the largest value in the column is 100%.
    function fillBars(host, barIdxs) {
        const rows = bodyRows(host);

        barIdxs.forEach(function (idx) {
            const values = rows.map(function (tr) {
                const cell = cellsOf(tr)[idx];
                if (!cell) {
                    return null;
                }
                const box = cell.querySelector('.content') || cell;
                const label = (box.firstChild && box.firstChild.nodeType === 3 ? box.firstChild.textContent : box.textContent);
                return parseAmount(label);
            });

            const max = values.reduce(function (acc, v) {
                return v !== null && v > acc ? v : acc;
            }, 0);

            rows.forEach(function (tr, i) {
                const cell = cellsOf(tr)[idx];
                if (!cell) {
                    return;
                }
                const box = cell.querySelector('.content') || cell;
                const value = values[i];

                let bar = box.querySelector('.tplcn-bar');
                if (value === null || max <= 0) {
                    if (bar) {
                        bar.remove();
                    }
                    return;
                }
                if (!bar) {
                    bar = document.createElement('div');
                    bar.className = 'tplcn-bar';
                    bar.appendChild(document.createElement('span'));
                    box.appendChild(bar);
                }
                const share = value / max;
                bar.firstChild.style.width = (share * 100).toFixed(1) + '%';
                bar.title = Math.round(share * 100) + '% of the column maximum';
            });
        });
    }

    function decorate(devices) {
        document.querySelectorAll('tr.grid-header-tr').forEach(function (headerTr) {
            const host = gridHostOf(headerTr);
            if (!host) {
                return;
            }
            const ths = Array.prototype.slice.call(headerTr.children);

            const macIdxs = columnIndexes(ths, MAC_KEYS);
            const alreadyNamed = columnIndexes(ths, NAME_KEYS).length > 0;
            if (macIdxs.length && !alreadyNamed) {
                fillNames(host, macIdxs[0], devices);
            }

            const barIdxs = columnIndexes(ths, BAR_KEYS);
            if (barIdxs.length) {
                fillBars(host, barIdxs);
            }
        });
    }

    function addStyles() {
        if (document.getElementById('tplcn-style')) {
            return;
        }
        const style = document.createElement('style');
        style.id = 'tplcn-style';
        style.textContent = [
            '.tplcn-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
            '.tplcn-mac { font-size: 11px; color: #9a9a9a; letter-spacing: .2px; }',
            '.tplcn-bar { margin: 5px auto 0; max-width: 90px; height: 4px; border-radius: 2px; background: #e6e6e6; overflow: hidden; }',
            '.tplcn-bar > span { display: block; height: 100%; background: #4acbd6; }',

            // Statistics: the grid header and body are two separate tables, so the widths
            // have to be set identically on both. Without table-layout: fixed the browser
            // redistributes them by content and the MAC column stays narrow. Column order:
            // ID | MAC Address | Connection Type | Security | Received | Sent.
            '#statisticsGrid table { table-layout: fixed !important; width: 100% !important; }',
            '#statisticsGrid tr > *:nth-child(1) { width: 7% !important; }',
            '#statisticsGrid tr > *:nth-child(2) { width: 33% !important; }',
            '#statisticsGrid tr > *:nth-child(3) { width: 13% !important; }',
            '#statisticsGrid tr > *:nth-child(4) { width: 13% !important; }',
            '#statisticsGrid tr > *:nth-child(5) { width: 17% !important; }',
            '#statisticsGrid tr > *:nth-child(6) { width: 17% !important; }'
        ].join('\n');
        document.head.appendChild(style);
    }

    // ---- run ----

    let timer = null;
    const observer = new MutationObserver(function () {
        clearTimeout(timer);
        timer = setTimeout(run, 250);
    });

    function run() {
        observer.disconnect();
        try {
            const devices = readStore();
            if (harvest(devices)) {
                writeStore(devices);
            }
            decorate(devices);
        } catch (e) {
            console.error('[tplink-names]', e);
        } finally {
            observer.observe(document.body, { childList: true, subtree: true });
        }
    }

    if (typeof GM_registerMenuCommand === 'function') {
        GM_registerMenuCommand('Client names: dump to console', function () {
            const devices = readStore();
            console.table(Object.keys(devices).sort().map(function (mac) {
                return {
                    MAC: prettyMac(mac),
                    Name: devices[mac].n,
                    IP: devices[mac].ip || '',
                    'Last seen': new Date(devices[mac].t).toLocaleString()
                };
            }));
        });
        GM_registerMenuCommand('Client names: clear stored database', function () {
            if (confirm('Really delete every stored client name?')) {
                writeStore({});
                location.reload();
            }
        });
    }

    addStyles();
    run();
})();
