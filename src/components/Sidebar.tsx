import { ReferenceControls } from './ReferenceControls';
import { MapSearch } from './Search';
import { OfflineReadiness } from './OfflineReadiness';
// Editing lock lives in the header so it stays visible with the sidebar collapsed.
export default function Sidebar() {
  return <aside className="operational-sidebar w-[360px] max-w-[85vw] h-full flex flex-col text-on-surface">
    <div className="flex-1 overflow-y-auto sidebar-scroll">
      <h2 className="sidebar-title">Map layers</h2>
      <div className="2xl:hidden px-4 pb-2"><MapSearch /></div>
      <ReferenceControls/>
      <OfflineReadiness/>
    </div>
  </aside>;
}
