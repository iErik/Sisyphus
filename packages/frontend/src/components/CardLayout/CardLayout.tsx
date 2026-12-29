import { useServerInfo } from '../../utils/server-info.ts';
import { Card, type CardProps } from '../Card/Card.tsx';
import { VersionLine } from '../VersionLine/VersionLine.tsx';

/** A page with one card, without the top bar. For what people see before they are in the app. */
export function CardLayout(card: CardProps) {
  const server = useServerInfo();
  return (
    // The card starts at a fixed height, so that it doesn't jump when an error appears.
    <div className="flex flex-col items-center gap-6 px-4 pt-18 pb-6">
      <header className="font-semibold">Sisyphus</header>
      <main className="flex w-full justify-center">
        <Card {...card} />
      </main>
      {server && (
        <footer className="max-w-full text-center text-xs wrap-anywhere text-muted">
          <VersionLine server={server} className="rounded-full px-2 outline-primary focus-visible:outline-2" />
        </footer>
      )}
    </div>
  );
}
