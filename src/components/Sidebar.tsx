import { ReferenceControls } from './ReferenceControls';
// Editing lock lives in the header so it stays visible with the sidebar collapsed.
export default function Sidebar() {
  return <aside className="operational-sidebar w-[360px] max-w-[85vw] h-full bg-surface-container-low flex flex-col text-on-surface border-r border-outline-variant/35">
    <div className="flex-1 overflow-y-auto p-5 space-y-5">
      <h2 className="text-xl font-bold pr-12">Map layers</h2>
      <ReferenceControls/>
    </div>
  </aside>;
}
