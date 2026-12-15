import { PictureInPicture2 } from 'lucide-react';
import { useApp } from '../ui/context';

/** Am Tisch: „Als eigene Fläche“ – derselbe Block noch einmal als Fläche neben der Seite (keine Kopie). */
export function PopOut({ pageId, blockId }: { pageId: string | null; blockId: string }) {
  const app = useApp();
  const open = app.openBlockPanel;
  if (!app.playing || !open || !pageId || !blockId) return null;
  return (
    <button type="button" className="ww-popout" title="Als eigene Fläche auf den Tisch" onMouseDown={(e) => e.preventDefault()} onClick={() => open(pageId, blockId)}>
      <PictureInPicture2 size={13} />
    </button>
  );
}
