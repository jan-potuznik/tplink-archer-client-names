# TP-Link Archer – client names next to MAC addresses

A userscript for the TP-Link Archer web UI. It remembers the name of every client it
sees and fills it in on the pages where the router only shows a bare MAC address —
mainly **Advanced → Wireless → Statistics**. It also draws a proportional bar under
each packet count.

Everything stays in your browser. The script makes no network requests of its own.

## The problem

The Archer UI knows your devices by name, but it does not show that name everywhere.
**Advanced → Wireless → Statistics** lists only MAC addresses, so you cannot tell which
station is pulling the traffic without cross-referencing another page by hand.

Before:

| ID | MAC Address       | Connection Type | Security | Received Packets | Sent Packets |
|----|-------------------|-----------------|----------|------------------|--------------|
| 1  | 3C-71-BF-02-9D-14 | 2.4GHz          | WPA2-PSK | 9.757K           | 7.617K       |
| 2  | A4-83-E7-6C-11-5B | 2.4GHz          | WPA2-PSK | 511.925K         | 1.727M       |

After:

| ID | MAC Address                                     | Connection Type | Security | Received Packets      | Sent Packets          |
|----|-------------------------------------------------|-----------------|----------|-----------------------|-----------------------|
| 1  | **Kitchen-Speaker**<br>3C-71-BF-02-9D-14 | 2.4GHz          | WPA2-PSK | 9.757K<br>`▏`         | 7.617K<br>`▏`         |
| 2  | **DESKTOP-4GQ8M2**<br>A4-83-E7-6C-11-5B  | 2.4GHz          | WPA2-PSK | 511.925K<br>`███████` | 1.727M<br>`███████`   |

The bar is scaled per column: the largest value in that column is 100 %.

## Install

1. Install [Violentmonkey](https://violentmonkey.github.io/) (or Tampermonkey).
2. Open `tplink-archer-client-names.user.js` — your userscript manager will offer to
   install it.
3. Open the router UI and browse around. The first page you visit that lists device
   names populates the database.

If your router is not on `192.168.0.1`, edit the `@match` lines in the script header.

## How it works

The Archer firmware returns its API payloads AES-encrypted
(`{"data":"<base64 blob>"}`), so hooking XHR and reading JSON is not an option.
The script works on the rendered DOM instead.

**Collecting.** On every DOM change it walks all table rows and records any row that
pairs a MAC address with a name. It is deliberately generic — it matches on the `name`
attribute the Archer grid widget puts on each `<td>` (`hostname`/`name`, `ipaddr`,
`mac`/`macaddr`) rather than on hard-coded selectors, because the column keys differ
between pages. Verified sources:

| Page | Gives |
|------|-------|
| Basic → Network Map → Wired / Wireless Clients | name, IP, MAC of online clients |
| Advanced → Security → Access Control → Online Devices | name, IP, MAC |
| Advanced → Parental Controls → *profile* → Modify → Add | **every device the router remembers**, including ones not currently connected |

That last one is the jackpot. The dialog looks paginated, but the pagination is pure
CSS — all rows are already in the DOM. Opening it once harvests the full list in a
single pass; on the test router that was 31 devices from one click. There is no need
to walk the pages.

**Storing.** `GM_setValue` under the key `tplink-client-names`, falling back to
`localStorage` if the script runs without grants. One entry per MAC: name, last seen
IP, timestamp.

**Filling in.** Any grid that has a MAC column and *no* name column gets the stored
name written into the MAC cell, on the line above the address. A new column is not
inserted on purpose: the grid lives in a fixed-width container and its header and body
are two separate `<table>` elements, so an extra column breaks the alignment of both.

**Bars.** Columns keyed `rxpkts`/`txpkts` get a bar under the value. Counts like
`1.727M` are parsed with their K/M/G/T suffix before scaling.

A `MutationObserver` re-runs the whole thing after every re-render, so it survives the
Refresh button and navigation inside the single-page UI.

## Menu commands

Available from the userscript manager's menu while the router page is open:

- **Client names: dump to console** — dumps the stored database as a console table.
- **Client names: clear stored database** — clears it (asks for confirmation).

## Configuration

All of it is near the bottom of the script, in `addStyles()`:

- **Statistics column widths.** The grid's header and body are separate tables, so the
  widths must be set on both and need `table-layout: fixed` to be honoured at all.
  They are percentages on `#statisticsGrid tr > *:nth-child(n)`, tuned for the
  six-column layout `ID | MAC | Connection Type | Security | Received | Sent`. Give the
  MAC column more than its 33 % if your device names are longer than the container can
  take, or drop Connection Type to `display: none` if you never look at it.
- **Bar colour** — `.tplcn-bar > span`, currently the TP-Link teal `#4acbd6`.
- **Name and MAC typography** — `.tplcn-name`, `.tplcn-mac`.

## Tested on

- Archer C6 v2.0, firmware 1.3.7 Build 20220613 rel.64828(4555)

Other Archer models sharing this web UI are likely to work; the collection side is
written against the grid widget rather than against a specific page, so the part most
likely to need adjusting is the Statistics column widths.

## Notes and limitations

- Names are whatever the router itself shows. To change one, rename the device in
  Basic → Network Map; the script picks the new name up on the next visit.
- Devices using randomised ("private") Wi-Fi MAC addresses appear under a new MAC
  whenever the client rotates it, so stale entries accumulate. Clear the database from
  the menu if it gets noisy.
- The database lives in the browser profile that installed the script. It is not synced
  and not shared between browsers.
- Nothing is ever sent anywhere. The script only reads the page and writes to local
  storage.

## License

MIT.
