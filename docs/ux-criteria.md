# UX criteria for the Command Center

These are the criteria used to review and redesign the interface in December 2026. C11 to C14 were added after the best-practice completeness audit of 16 December 2026, and cover what happens to information after it is drawn. Each one comes from published guidance on control-room, emergency-management or map interfaces. Each finding below names the criterion it fails.

## Criteria

| # | Criterion | Source |
|---|-----------|--------|
| C1 | **Organize around the operator's goals.** Show the right data for the decision, not more data. Support perception (what is happening), comprehension (what it means) and projection (what happens next). | Endsley, *Designing for Situation Awareness*, principle 1 ([Oxford Handbook of Cognitive Engineering](https://academic.oup.com/edited-volume/34402/chapter/296618526); [NDIA slides](https://ndia.dtic.mil/wp-content/uploads/2012/armaments/WednesdayEndsley.pdf)) |
| C2 | **Calm by default, color for exceptions.** A neutral base makes abnormal states stand out in peripheral vision. Reserve red for danger, and never use it for routine actions. | ISA-101 high-performance HMI ([ISA](https://www.isa.org/web/acom/article/the-high-performance-hmi); [Inductive Automation](https://docs.inductiveautomation.com/docs/8.3/ignition-modules/vision/common-tasks-in-vision/high-performance-hmitechniques.md); [control.com](https://control.com/technical-articles/going-gray/)) |
| C3 | **Never rely on color alone.** Pair color with shape, size, text or icons, so the status reads for color-blind operators and on washed-out wall displays. | ISA-101 practice; WCAG 2.2 SC 1.4.1 |
| C4 | **Visibility of system status.** Operators must know whether they are looking at live data, stale data or changes that have not reached the server. Show status when it matters, not as decoration. | Nielsen heuristic 1; [Esri / Missouri SEMA](https://www.esri.com/en-us/industries/blog/articles/how-missouri-sema-modernized-situational-awareness-with-gis): design for poor connectivity |
| C5 | **Clarity over volume.** Put the most critical information in one place that can be read at a glance. | [Esri / Missouri SEMA](https://www.esri.com/en-us/industries/blog/articles/how-missouri-sema-modernized-situational-awareness-with-gis); [USDA dashboard guidance](https://pdi.scinet.usda.gov/image/help/en/dashboards/12.1/reference/author-effective-dashboards.htm) |
| C6 | **Recognition over recall, and no hidden state.** Active filters and modes must be visible on the map, so an operator never mistakes a filtered view for the whole province. | Nielsen heuristics 1 and 6; Roth & Harrower, [interactive map design guidelines](https://geography.wisc.edu/cartography/projects/publications/RothHarrower_2008_CP.pdf) |
| C7 | **Avoid minimalist widgets.** Map controls should show their choices, rather than hide them behind generic dropdowns. | Roth & Harrower 2008 |
| C8 | **Large, forgiving targets and legible type.** Targets are at least 44 px for stylus and touch. Text is at least 12 px and meets 4.5:1 contrast. Touch is less precise than a mouse. | WCAG 2.2 SC 2.5.8 and 1.4.3; [NN/g mobile maps](https://www.nngroup.com/articles/mobile-maps-locations/); PRODUCT.md |
| C9 | **Clear mode boundaries.** The operator always knows which workspace they are in, and whether editing is unlocked. | PRODUCT.md principle 5; Nielsen heuristic 1 |
| C10 | **Time is part of the picture.** Show the current time and how old each report is, as relative ages ("38 min ago") rather than only raw timestamps. | Endsley, comprehension and projection levels |
| C11 | **Every report has a state, a time and an owner.** An operator can tell whether a report is unverified, active or resolved, when that last changed, and who changed it. | ICS 214 activity log ([FEMA ICS forms](https://training.fema.gov/emiweb/is/icsresource/assets/nims%20ics%20forms%20booklet.v3.pdf)); WebEOC Significant Events and Sign In/Sign Out boards ([board definitions](https://tlcgis.org/eoc/Help/Board-Definitions)); NDRRMC SitRep "Actions taken" column |
| C12 | **Alarms wait for acknowledgement, and stay rare.** Only Severe and Critical alarm. An alarm stays visible until acknowledged, then turns calm. Bursts are grouped. | ISA-18.2 alarm states ([state diagram](https://documentation.iconics.com/v10.97.3/Content/Alarming/Alarm%20Server/Alarm%20References/alarm-state-transition-diagram.htm)); EEMUA 191 rate bands ([ASM benchmark](https://process.honeywell.com/content/dam/process/en/documents/document-lists/doc_asm-consortium/white-papers/February%2028%202005%20-%20Acheiving%20Effective%20Alarm%20System%20Performance%20Benchmarking.pdf)); [Helgerson et al. 2018](https://par.nsf.gov/servlets/purl/10091262) |
| C13 | **Report in the form the next level reads.** Exports follow the NDRRMC SitRep and DSWD DROMIC layout, are numbered and carry one "as of" cut-off. | [NDRRMC SitRep #12, STY Rolly](https://archive.org/download/ndrrmc-sitrep-20/NDRRMC_20-22W_Rolly_SitRep%2312.pdf); [DSWD DROMIC report](https://dromic.dswd.gov.ph/wp-content/uploads/2024/12/DSWD-DROMIC-Report-4-on-the-Effects-of-Shear-Line-as-of-05-December-2024-6AM.pdf) |
| C14 | **The picture survives the network.** Everything an operator needs to act works offline, and the app says whether this device is ready. | [Esri / Missouri SEMA](https://www.esri.com/en-us/industries/blog/articles/how-missouri-sema-modernized-situational-awareness-with-gis); [MDN PWA caching](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching); [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/) |

## Findings in the September build and what changed

| Finding | Fails | Change |
|---------|-------|--------|
| A Critical flood and a Minor drill drew the same white map tile. Severity was invisible on the map. | C1, C2, C3 | Markers now have a severity ring, scale with severity and carry a shaped badge (◆ critical, ▲ severe, ● moderate). Critical markers draw on top and pulse once on arrival. The sidebar has a key. |
| The summary strip showed "Roads not passable: 1" in the same neutral style as "0". | C2, C5 | Summary tiles turn red or amber with an icon only when something is abnormal. The incident tile names critical and severe counts. |
| No way to tell whether the data was live, stale or waiting to sync. | C4 | Exception-only status chip: offline, changes waiting to sync, or data older than 2 minutes. When all is well it shows nothing, which keeps the earlier "no decorative labels" decision. |
| A filtered view (one municipality, one incident type, incidents hidden) looked like the full picture. | C6 | A "Filtered view" bar on the map lists every active filter and has one-tap Reset. |
| Edit lock state was only in the sidebar button, and the mode switch looked like two loose links. | C9 | The header has a Map / Planning segmented switch, with the current page marked, and an editing-state chip. |
| The primary button color was red, the same as danger. | C2 | Primary actions use blue. Red is kept for danger and critical states. |
| The incident card used 9–10 px uppercase labels, a 20 px close icon without a name, and "Modify Record" jargon. | C8, C10 | Readable labels, a 40 px named close button, a severity pill with an icon, relative age, and Zoom to / Edit / Delete as full-size buttons. |
| Basemap was a dropdown that opened on "Select basemap". | C7 | A visual three-way picker: Street, Terrain, Satellite. |
| Small summary labels were 11 px at 55–60% opacity, below 4.5:1 contrast. | C8 | 12 px at higher contrast. |
| There was no clock on a wall-display tool. | C10 | Live clock in the header. |
| On phones, the summary cards wrapped into four rows over the map. | C5, C8 | One horizontally scrolling row. |

## Second pass: calmer map overlays (December 2026)

Review feedback: the first redesign's map overlays were overwhelming. The information stays, but less of it competes for attention at once.

| Finding | Fails | Change |
|---------|-------|--------|
| The summary strip was about 110 px tall, filled whole tiles with red, and showed a detail line on every tile. | C2, C5 | Each tile is one line ("7 incidents"). A second line appears only when the tile is abnormal, and only the icon, number and detail take color. The full wording is in each tile's name and tooltip. |
| Every marker above Minor had a badge, and critical and severe markers had glow halos, so the map was full of marks. | C2, C5 | Only critical (◆) and severe (▲) carry a badge. Moderate and minor are told apart by ring color, ring width and size. Markers are about 15% smaller, and the halos are gone. Critical still draws on top. |
| Critical markers rippled three times on arrival. | C2 | They ripple once, as the criteria table already said. |
| The blue "Unlock editing to add reports" button competed with the map, and the header already has the editing chip. | C2, C9 | A quieter white "Unlock to add reports" pill. |

## Third pass: polish and calm (December 2026)

Review feedback: make the whole experience feel more refined without adding visual load. Each change below removes noise or fills a gap in status.

| Finding | Fails | Change |
|---------|-------|--------|
| The header title repeated the workspace name ("Interactive Map" next to the "Interactive map" switch). | C5, C9 | The title is now "Command Center · Camarines Norte PDRRMO" in both workspaces. The switch alone names the mode. |
| A blue line ran under the header in Monitor, so color appeared where nothing was abnormal. | C2, C9 | Monitor has no colored edge. Planning keeps its orange edge, so the less common workspace is still marked. |
| Analytics and Help were bright blue text, competing with the summary strip. | C2 | Header tools are neutral grey. Blue marks only the tool that is open. |
| The layer panel mixed a 28 px title, uppercase grey headings, bold field labels and two select styles. | C5, C8 | A 20 px title, sentence-case section names, one card style and one select style. Basemap is a one-row segmented control that still shows all three choices (C7). |
| A filtered sidebar section looked the same as an unfiltered one. | C6 | Location and Incidents show a blue "Filtered" tag when they hide part of the province, and Location has a one-tap Clear. |
| The "Filtered view" bar was a black slab over the map. | C2, C6 | A light blue bar that matches the panel's "Filtered" tags, with a blue "Show all" button. |
| Before the first load finished, the strip said "0 incidents · 0 roads closed", which reads as an all-clear. | C4 | "Loading reports…" until the first load finishes, then the real counts. |
| Offline showed only a wifi icon on phones, and on desktop it did not say how old the data was. | C4, C10 | The status names the last update time. On phones it becomes a full-width line under the header with the detail spelled out. |
| On phones the header took two rows (about 160 px) and the map attribution wrapped to two lines over the scale bar. | C5, C8 | One 56 px header row with a short "Map / Planning" switch and 44 px icon tools. Attribution is one line at 11 px. |
| On phones the open layer panel squeezed the map to a sliver with clipped controls. | C8 | The panel floats over the map with a dimmed backdrop; tapping the map closes it. |
| Markers, popups and the incident card bounced in with an overshoot. | C2 | They fade and settle without overshoot. The single critical ripple is the only motion that asks for attention. |
| In Planning an empty "Hazard legend" card sat open over the map, and a greyed-out "New plan" button sat under the PIN prompt. | C5 | The legend is a one-line chip until a hazard layer is on. View-only users see only the PIN prompt. |
| Type rendered differently on Apple and Windows machines, and "Il1" looked alike. | C8 | Inter everywhere, with its disambiguation glyphs (tailed l, serifed I). Secondary text uses solid greys at 4.9:1 or better. |

## Follow-up: data freshness (December 2026)

Review of the polish pass found three places where the status cues could mislead. All three fail C4.

| Finding | Fails | Change |
|---------|-------|--------|
| A fresh incident feed hid a stale evacuation-center feed, because both shared one "last fetched" time. | C4 | Each feed keeps its own time. The status uses the oldest one and names the feed that has gone quiet ("Evacuation centers not updated since 02:11"). |
| On a slow link, an earlier poll that answered late could put older reports back on the map. | C4 | Each fetch takes a ticket, and a response older than one already applied is dropped. A record already saved at a newer version is never rolled back to an older server copy. |
| Plans and templates saved only on this device were missing from the header's sync count. | C4 | They are counted with pending incidents and centers ("2 changes not sent yet"). |
| A feed that had never answered did not count toward the picture's age, so the status could look current while one feed was silent. | C4, C10 | A feed counts from when it was first asked until it answers. The status stays "loading" until some feed has answered. |
| A feed was marked fresh before its snapshot was saved, so a failed save still looked current. | C4 | A feed is marked fresh only after its snapshot is merged into the local cache. |
| A poll requested before a local create, edit or delete could delete the new report, undo the edit, or bring back the deleted one. | C4 | Each local write records which poll came before it. That poll can neither overwrite nor delete the record. The merge runs in one storage transaction. |
| "Changes not sent" took the header's one status slot, which hid a stale picture. | C10 | A stale picture now takes the slot and carries the unsent count in its detail. |
| Plan saves were counted only at the next 15 s poll. | C4 | The count follows the local database live, so it changes the moment a plan is saved. |

## Fourth pass: the operations layer (December 2026)

The best-practice audit (gaps G1 to G17) found the display layer at or above practice but the operations layer missing: who did what, what state a report is in, which alarms are new, and the report the next level reads. Each change below maps to the rule it fixes. Decisions D1 to D7 are the ones in the adoption plan.

| Finding | Fails | Change |
|---------|-------|--------|
| Everyone signed in with one anonymous PIN, so no change could be traced to a person, and an unlocked screen stayed unlocked. | C11 | After the PIN, staff give a name and role (D1). Recent names on the device are one tap. Editing locks after 30 minutes without use. The header names who is signed in and how many others are on shift. |
| The server kept only method and path for writes; there was no readable log. | C11, C10 | An operations log records every create, change, acknowledgement, delete, alert status and situation report, field by field, with who and when. Edits made offline keep their own author and time and say "made offline, sent later". Each card shows its own history. |
| A report was either on the map or deleted: no unverified, active or resolved. | C11, C1 | Incidents have a status (Reported, Verified, Active, Resolved) with its time. New reports start as Reported and draw a dashed ring; resolved ones fade and hide unless "Show resolved incidents" is on. Existing reports became Active (D3), and Analytics lists open ones older than 30 days for review. |
| The same flood could be entered twice by two desks. | C11 | A new report within 500 m of an open one of the same type asks "Possible duplicate" before it is saved. |
| Every critical marker pulsed forever, on every redraw, whether anyone had seen it or not. | C12, C2 | Only new, unacknowledged Severe and Critical reports pulse. A header chip ("2 new critical · 1 severe") stays until someone acknowledges them for the whole room (D2), then turns calm. Raising a report to Severe or Critical asks again. More than 10 in 10 minutes groups them by municipality with one "Acknowledge all". Sound and system notification are opt-in and only when the tab is hidden. |
| The Word export was a dashboard printout, not the SitRep shape the region and NDRRMC read. | C13 | Situation reports are numbered by the server, carry one "as of" time, follow the NDRRMC section order (overview, affected population inside and outside centers, casualties, damaged houses, lifelines, roads, ports, suspensions, incidents, calamity, response), and leave sections the app does not record as labelled blanks so a blank never reads as zero. Each keeps its snapshot, so any number can be downloaded again as issued. The old export is now "Export overview". |
| Power, water and communications status had nowhere to go, and people outside centers were invisible. | C13, C1 | Lifeline pins (Interrupted, Partly restored, Restored) with a summary tile that appears only while a service is out. Families and persons displaced outside centers are entered per barangay, the DROMIC way. |
| The app could not say whether a device would work in the field, and tiles shared one unbounded cache with the app. | C14, C4 | The layers panel says "Ready to use offline" or what is missing: app saved, reports saved as of when, map tiles saved. Tiles have their own cache capped at 1,500 viewed tiles. No bulk prefetch: the OSM tile policy forbids it (D5 is open for a self-hosted province basemap). |
| Finding a barangay or a named report meant scrolling dropdowns or the map. | C7, C8 | One search box for municipalities, barangays, reports and evacuation centers; "/" focuses it. |
| The EOC activation level lived outside the app. | C1, C11 | Staff set White, Blue or Red alert on purpose with an optional reason. It is logged, goes into each situation report, and shows in the header only when raised (C2). Level names follow common Philippine EOC practice until the office confirms its own (D6). |
| Handover meant reading the whole log. | C10, C11 | "Since my last shift" opens with one line: what changed while you were away and what still needs attention. |
| Monitor had only Escape; the room screen showed the same busy layout as a desk. | C8, C5 | N jumps to the next new severe or critical report, A analytics, L layers, W wall display, ? the list. Wall display (or ?wall=1) enlarges the summary and hides the side panel and editing controls. |

Not done in this pass, by decision: photos on reports (D7 needs a file store), Filipino and Bikol labels (need native review), a public advisory draft, and an automatic PAGASA or PHIVOLCS feed (D6 needs a confirmed source).
