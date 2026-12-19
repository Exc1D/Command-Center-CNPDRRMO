import { severityShapeSvg } from '../lib/severityShape';

export function SeverityShape({ level, size = 14, className = '' }: { level: string; size?: number; className?: string }) {
  return <span aria-hidden="true" className={`severity-glyph ${className}`} dangerouslySetInnerHTML={{ __html: severityShapeSvg(level, size) }} />;
}
