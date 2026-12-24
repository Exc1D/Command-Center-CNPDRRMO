# UX criteria for the Command Center

These are the criteria used to review and redesign the interface in December 2026. Each one comes from published guidance on control-room, emergency-management or map interfaces. Each finding below names the criterion it fails.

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

## Follow-up: dialogs and cards (December 2026)

This pass covered the screens the first review skipped: the detail cards, the PIN dialog, the report form, the add-center dialog and the planning review. Earlier feedback said the redesigned overlays were overwhelming, so the fixes favour less: one card at a time, color only for abnormal states.

| Finding | Fails | Change |
|---------|-------|--------|
| An incident card and an evacuation-center card could be open at once, stacked over the map. | C5 | Opening one closes the other. |
| Clicking a center opened a map popup and the side card with the same facts. | C5 | The popup is gone. Hovering a center shows a one-line label (name and occupancy); clicking opens the card. |
| The center card used its own layout, small uppercase labels and a red "Update occupancy" button, so a routine update looked like a danger action. | C2, C8 | It matches the incident card. Occupancy is a meter with "% full", families inside and the age of the last update. Status is a four-option segmented control, counts are grouped "Inside now" and "Served so far", and the update button is blue. Red is kept for Delete. |
| The PIN dialog showed a red alarm icon when unlocking for editing. | C2 | A blue lock for unlocking. The red bin appears only when the PIN confirms a delete. |
| In the report form, the Save button sat below the fold on laptop screens, and severity was a dropdown. | C7, C8 | The body scrolls and Save stays pinned at the bottom. Severity is four labelled buttons that carry the same shapes as the map markers (C3). |
| The add-center dialog used title-case labels and a "Save" button that stayed silent about what was missing. | C4, C8 | Sentence-case labels, and the button says what is still needed ("Add a capacity to save"). |
| The planning review listed each missing item twice: in the checklist and again in an orange box below. | C5 | The checklist shows progress ("2 of 5 done"). The box lists only what the checklist does not, such as the PIN, the editing lock or unsaved changes. |

## Follow-up: Analytics, Planning and wording (December 2026)

| Finding | Fails | Change |
|---------|-------|--------|
| A place whose only report was a minor drill showed a red "No evacuation center recorded". "Enough space" was green. | C2 | Red only when people are known to be affected and there is no center. A missing count with no center is amber. Normal states are grey with a check icon. |
| "Incidents by hazard" drew each bar in its hazard colour, a rainbow with no alarm meaning. | C2 | Grey bars. The small hazard symbol beside each name still identifies the type. |
| The Analytics panel cut the status strip off mid-word ("2/3 cent"). | C5 | The strip is hidden while Analytics is open, since the panel repeats its counts. A loading or failed strip stays visible. |
| Planning's system orange (#ff9500) was 2.2:1 with white text and as text on white. | C8 | The planning colour is #bf5700 (4.6:1 with white). Active mode text in the header uses a darker ink. |
| Off switches were a pale fill at 1.2:1 against white. | C8 | Off switches have a 3:1 edge (WCAG 1.4.11). |
| Plan object actions, Undo/Redo and several planning labels were 10–11 px; the object buttons were about 26 px tall. | C8 | 12 px minimum text; the object buttons are 44 px tall. |
| On phones, Planning opened to a bare map: the plan list starts closed and nothing said where to begin. | C1 | An "Open plans" button, matching "Unlock to add reports" on the map. |
| "Include legacy records" sat among the everyday incident controls for a rare, archival need. | C5 | Moved to Analytics, shown only when such records exist, with a count and the retired type names. |
| The household dataset was labelled "Population". | Clarity (client request) | Called "Households" throughout: the map layer, the records card, "Households in hazard zones", and the incident estimate. Person counts derived from it read "household members". The barangay card's census figure keeps "Population", because it counts people. The incident field reads "People affected", matching the card. |

## Design identity: the chart room (December 2026)

Review feedback: the interface "looks awesome but screams generic, soulless app". It was: the palette was the iOS system palette, the type was Inter, and the corners were phone bubbles. Nothing about it said *Camarines Norte* or *disaster operations*.

The identity now comes from the work itself. A provincial operations room plans on charts: NAMRIA topographic sheets, nautical charts of a coastline that faces the Pacific, PAGASA warning maps. Every visual decision below is borrowed from that world, and each one also has to earn its place under C1–C10. Nothing is decoration.

| Element | Where it comes from | What it does for the operator |
|---------|---------------------|-------------------------------|
| **Chart paper and printer's ink** (`#f1efe8`, `#16202a`) in place of iOS grey and black. | Printed charts. | A calm, warm base (C2) that keeps ink at 14:1 and secondary text at 5.3:1 or better (C8). |
| **Deep sea blue** (`#0f5a8a`) for actions. | Chart water tints. | The one colour that means "you can press this"; 7.4:1 with white text. |
| **Chart-overprint magenta** (`#9b1c66`) for Planning. | On nautical charts, magenta marks what is printed over the base chart. A plan is exactly that. | A mode colour (C9) that cannot be mistaken for the orange of a severe incident, which the old planning orange could. |
| **Graduated border** around the map, alternating ink and paper by interval of arc, aligned to real latitude and longitude, with degree labels on the margin. | The border of every chart. | Orientation at a glance, and a shared frame of reference when operators talk about positions. Labels hide where a panel covers them; the layer never takes a click. |
| **Pointer readout** in degrees and decimal minutes (`14°06.80'N 122°57.31'E`). | How positions are passed by radio. | An operator can read a position to a field team without another tool (C1). |
| **Muted street map** (desaturated, slightly warm). | Printed charts keep the base quiet. | The saturated marks on screen are the ones that mean danger (C2). Satellite keeps true colour. |
| **Atkinson Hyperlegible Next** for interface text. | Drawn by the Braille Institute for low vision. | Keeps 1/l/I and 0/O apart under stress and fatigue (C8). |
| **Atkinson Hyperlegible Mono** for coordinates and the clock only. | Instrument read-outs. | Strings read aloud over the radio keep a fixed rhythm. Counts stay in Next with tabular, slashed-zero figures: the mono gave commas a full cell ("1 , 280"). |
| **Newsreader** for the masthead and real place names only, never below 17 px. | Cartographers letter towns and barangays in a serif. | Places read as places, apart from the interface around them (C5). Titles of events, dialogs and panels are sans. |
| **Cartouche** for the first-run guide: ruled frame with the graduated band along the top. | A chart's title block. | The first screen a new operator sees says what kind of tool this is. |
| **Crisper corners** (14 px cards, 9 px buttons) and edge-first shadows. | Paper on a table, not floating bubbles. | Panels read as layers over the map, with less visual noise. |

All three typefaces are bundled with the app, so they render the same offline in the field. They are no longer fetched from a font service at run time.

### Second critique: finishing the interior (December 2026)

An independent design review found the identity stopped at the frame. It made these changes:

- **One set of status inks** (`src/lib/palette.ts`, mirrored as `--status-*` in CSS): critical `#a8121a`, severe `#b5540a`, moderate `#8f6200`, minor `#5b636c`, ok `#2f7d4f`. They replace eight reds and the leftover Tailwind and iOS colours. Red now means danger to life and nothing else: a full evacuation centre is orange, and a shelter shortfall in Analytics is orange.
- **Severity badges are drawn as SVG shapes**: a diamond for critical, a triangle for severe, a square for moderate, and no badge for minor. They are 18 px on the map. The old ◆ and ▲ were in none of the bundled fonts. Closed and limited roads carry a road-sign badge, so they are not told apart by cone colour alone.
- **Marker glyphs are ink.** The ring and badge are the only colour code on a marker.
- **Hazard layers keep the official legends.** The chart-tint re-ink (one hue per hazard) was reverted at the client's request: staff compare the map against printed MGB, PHIVOLCS and Project NOAH maps, so flood is purple, landslide is red, green and yellow, as in the source legends. Fills are 40% with half-strength edges, so incident rings stay readable on top.
- **Planning drawings default to overprint magenta.**
- **The night palette** is behind the Night/Day switch in the header, and follows the device setting until someone chooses. It uses dark paper and warm light ink. Every status ink is at least 4.5:1 on the night card. The street map is printed in negative and dimmed.
- **Pins that overlap fan out** into a ring around their shared spot, worst first. A hairline and a dot lead back to each true position.
- **The map opens with the whole province filling the screen** (quarter-step zoom).
- **Evacuation centres show by default.**
- **Shelter readiness ranks confirmed shortfalls first**, largest first, ahead of missing records and missing counts.
- **The summary strip says "Whole province"** when the map is filtered. Its critical tile flies to the critical incident.

### Follow-up (December 2026)

| Problem | Criterion | Change |
|---|---|---|
| Hazard tints no longer matched the printed MGB, PHIVOLCS and Project NOAH maps staff check against. | Client request | The official legend colours are back (see above). |
| On desktop the Analytics panel covered the east half of the map, where most incidents are. | C1, C5 | From 1360 px wide the panel docks beside the map: the map narrows, and if it was showing the whole province it refits to keep all of it in view. Narrower screens float the panel over the map as before. |
| Pins on phones are drawn 32–40 px, under the 44 px target. | C8 | On touch screens each pin answers a 44 px tap through an invisible disc. The drawn size stays, so dense clusters still fan apart cleanly. |
| The Planning header showed no edit state and had no Analytics. | C4, C9 | Planning has the same editing chip and Analytics button as the map. The chip also says "Plan read-only" when another planner holds the plan; pressing it offers to take over. |
| Entering the PIN with a saved plan open left that plan read-only. | C4 | Unlocking now takes the plan's edit lock. Locking saves unsaved changes first (after asking) and frees the plan for other planners. |
| The header ran off screen on tablets and took two rows on some phones. | C5, C8 | One row at every width from 360 px: the title, the date and the button labels give way in turn. |
| The Planning tool dock covered the buttons of an open incident card. | C5 | Detail cards stop above the dock. |

## Function pass: fewer steps, fewer mistakes (December 2026)

The look stayed the same. This pass went after steps that took too long, answers the map could not give, and mistakes it let through.

| Problem | Criterion | Change |
|---|---|---|
| Getting to a barangay meant two lists of up to 52 names; reports, centers and facilities could not be searched at all. | C1, C8 | **Find**: one box for all of them, opened with `/`, Ctrl+K or the search button. It forgives accents, short forms (sto., brgy.) and misspellings, and reads coordinates in three notations. Before anything is typed it lists what needs attention. The group with the best match comes first, so Enter on a barangay's name opens the barangay. |
| The barangay filled in from a pin was the nearest barangay *center*. Against the PSA outlines it was wrong for 29% of 4,000 random points on land. | C4 | The outline the pin sits in decides. With the real function: 0 wrong in 1,500 points. The nearest center is only the fallback offshore. |
| 25 barangays (Daet I–VIII, Mercedes I–VII, Vinzons I–III and others) had a trailing space in the boundary file, so clicking them never matched. | C4 | Names are trimmed when the file is read. |
| An incident could only be deleted, so the map filled up or the record was lost. | C2, C4 | **Mark resolved** takes it off the map and out of the counts. It stays in the Word report and the CSV, can be shown again, and can be reopened. |
| A critical report from another station appeared as one more pin. | C1, C4 | An alert stays until it is opened or dismissed. Only new or raised Critical and Severe reports and closed roads qualify (C2). One's own reports never alert. Phones show one at a time. |
| "Who do I call, where can they go?" needed other lists. | C1 | Report cards show the barangay captain's number (already public on the place card) and the three nearest centers that still have room. |
| A misplaced pin had to be deleted and entered again; a center's name or capacity could not be corrected. | C4 | **Move** on pins (drag or tap, with the barangay named before saving) and **Edit** on centers. Editing a center never overwrites a newer head count. |
| The same event was entered twice; typed work was lost on a stray Escape. | C4 | The form points out a report of the same hazard within 500 m and 24 hours, and asks before discarding. Reports can carry their real time, not the time of typing. |
| On a small phone the card's buttons were below the fold, and in Planning the tool dock covered Save. | C5, C8 | The card's buttons stay at its foot. The dock steps aside while the plan panel is open, and the Map step has a "Draw on the map" button. |
| Going offline right after the first visit left a blank map. | C10 | The outlines and facilities are stored with the app on the first visit. |

Deliberately left out: a filter that is remembered between visits. A new shift must never start on a map that hides reports (C4); only the basemap and layers are remembered.

## Map pass: the map answers back (December 2026)

The map showed the right things but felt inert. This pass makes it respond, without adding decoration: every motion below is a reply to something the operator did, is short, and never loops.

| Problem | Criterion | Change |
|---|---|---|
| A click on a place did nothing for half a second, the wait for a possible double-click. | C1, C8 | The place lights up at once and is picked after 240 ms. A slower double-click still zooms, and undoes the pick. |
| Pointing at a place gave only its name. | C1 | The place is lit, and its label adds active incidents, closed roads, spaces left in open centers, and population. |
| A filtered map looked like an unfiltered one apart from the bar at the top. | C6 | Everything outside the picked place dims. Hazard zones and pins sit above the shade and keep their full colour. |
| Every move took 1.5 s, near or far, and could end with the target under a card. | C5 | A hop takes under half a second and the longest flight 1.3 s. Places fit their real outline, in the part of the map no card covers. |
| The wheel zoomed in steps after a pause. | C8 | Zoom follows the wheel or trackpad towards the pointer. Frame labels are re-checked only when the map rests, which keeps the glide smooth. |
| There were no zoom buttons, though the shared screen is used with a stylus. | C8 | + / −, and one button for the whole province, all 44 px. Phones pinch, so they get only the last. |
| Zooming out showed the province cut off by a hard edge until the motion stopped. | C1 | Outlines are drawn past the edge of the view and redrawn on the way, so they stay whole. |
| With the NOAH flood layer on, the map froze for over 4 seconds after every zoom. | C1 | The zones are handed to the browser as one path. The same zones are drawn in about 0.2 s. |
| Pins could be focused from the keyboard but not opened. | C8 | Enter or Space opens the focused pin. |
| Nothing linked an open card to its pin. | C1 | The pin gets a blue ring (blue is selection, never severity) and the map slides only if the card would cover it. Pointing at a nearby center in the card draws a line to it with the distance; resting there brings both into view. |
| Checking all reports meant going back to the map between each. | C1 | The card steps to the previous or next report, most urgent first. |
| Pins and labels slid in from up to 8% of the way across the map. | C2 | The arrival scale was on the element Leaflet positions, so it scaled the position too. It now applies to the drawing inside. |
| Barangays with two phone numbers had one link that dialled both run together. | C4 | One link per number. |

Escape steps back out: card, Analytics, barangay, municipality. With reduced motion set, the map jumps straight to its target and the wheel zooms in Leaflet's plain steps. Planning keeps the zoom buttons and flights but not the picking, because its filters belong to the plan.
