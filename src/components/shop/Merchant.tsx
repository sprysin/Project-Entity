import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { playSound } from '../../audio';
import { cardRegistry, type CardDefinition } from '../../cards/CardRegistry';
import { sortedCards, type CardPool } from '../../decks';
import { buySingle, changeCampaign, sellCampaignCard } from '../../desktop/storage';
import { cardPrice } from '../../game/expedition';
import { merchantStock, sellableCopies, type SinglePurchases } from '../../shop/merchant';
import { openPack, PACK_SIZE, ROTATION_MS } from '../../shop/PackLogic';
import type { Pack } from '../../shop/packs';
import { CardDetail } from '../cards/CardDetail';
import { CardPreview } from '../cards/CardPreview';
import Glint from '../common/Glint';
import { asCard } from '../campaign/expedition/cards';
import { PackArtwork } from './PackOpening';
import { TraderCardStack, TraderCounter, type Ware } from './TraderCounter';
import './Merchant.css';

export type MerchantProps = {
  glint: number;
  owned: CardPool;
  purchases?: SinglePurchases;
  refresh: () => void;
};

function SaleWallet({ balance }: { balance: number }) {
  const [displayed, setDisplayed] = useState(balance);
  const lastDisplayed = useRef(balance);
  useEffect(() => {
    const from = lastDisplayed.current;
    if (balance <= from || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      lastDisplayed.current = balance;
      setDisplayed(balance);
      return;
    }
    const start = performance.now();
    let frame: number;
    const countUp = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - start) / 650));
      lastDisplayed.current = from + Math.floor((balance - from) * progress);
      setDisplayed(lastDisplayed.current);
      if (progress < 1) frame = requestAnimationFrame(countUp);
    };
    frame = requestAnimationFrame(countUp);
    return () => cancelAnimationFrame(frame);
  }, [balance]);
  return <>
    <span aria-hidden="true"><Glint amount={displayed} /></span>
    <span className="sr-only" role="status">{balance.toLocaleString()} Glint</span>
  </>;
}

function RotationClock({ expiresAt, onExpire }: { expiresAt: number; onExpire: () => void }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => {
      const time = Date.now();
      if (time >= expiresAt || time < expiresAt - ROTATION_MS) onExpire();
      setNow(time);
    };
    const timer = window.setInterval(tick, 1000);
    window.addEventListener('focus', tick);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', tick); };
  }, [expiresAt, onExpire]);
  const remaining = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  return <div className="expedition__glint merchant-clock"><small>NEXT ROTATION</small>
    <strong>{String(Math.floor(remaining / 60)).padStart(2, '0')}:{String(remaining % 60).padStart(2, '0')}</strong>
  </div>;
}

export function Merchant({ glint, owned, purchases, refresh, onBack, onOpen }: MerchantProps & {
  onBack: () => void;
  onOpen: (pack: Pack, batches: CardDefinition[][]) => void;
}) {
  const [stock, setStock] = useState(() => merchantStock(Date.now()));
  const [fade, setFade] = useState<'rotation' | 'sell' | 'shop' | 'in' | null>(null);
  const curtain = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (fade && fade !== 'in') curtain.current?.showModal();
  }, [fade]);
  const startRotation = useCallback(() => setFade(current => current ?? 'rotation'), []);
  const [busy, setBusy] = useState(false);
  const tradeInProgress = useRef(false);
  const [sales, setSales] = useState(0);
  const [notice, setNotice] = useState('');
  const [inspected, inspect] = useState<CardDefinition | null>(null);
  const [selling, setSelling] = useState<CardDefinition[] | null>(null);
  const available = (card: CardDefinition) => sellableCopies(card.id, owned[card.id] ?? 0);
  const inventory = sortedCards().filter(available);

  async function trade(action: () => Promise<void>) {
    if (tradeInProgress.current || fade) return;
    const time = Date.now();
    if (!selling && (time >= stock.expiresAt || time < stock.expiresAt - ROTATION_MS)) {
      startRotation();
      return;
    }
    tradeInProgress.current = true;
    setBusy(true);
    setNotice('');
    try {
      await action();
      refresh();
      if (selling) {
        setSales(count => count + 1);
        playSound('gain-stat');
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'The purchase could not be saved.');
    } finally {
      tradeInProgress.current = false;
      setBusy(false);
    }
  }

  const packs: Ware[] = stock.packs.map(({ pack, price }) => {
    const buy = (count: number) => trade(async () => {
      const batches = Array.from({ length: count }, () => openPack(pack));
      await changeCampaign(-price * count, batches.flat().map(card => card.id));
      onOpen(pack, batches);
    });
    return {
      key: pack.id, name: pack.name, price, color: pack.color, buy: () => buy(1),
      sample: <div className="merchant-pack" style={{ '--pack-color': pack.color } as CSSProperties}><PackArtwork pack={pack} /></div>,
      display: <div className="merchant-chase">{pack.chaseCardIds.map(id => {
        const card = cardRegistry.getCard(id)!;
        return <button key={id} aria-label={`Inspect ${card.name}`} data-sound="select-small" onClick={() => inspect(card)}>
          <CardDetail card={asCard(card, id)} />
        </button>;
      })}</div>,
      details: <><h3>{pack.name}</h3><p>{pack.description}</p><strong>{PACK_SIZE} CARDS / PACK · {pack.cardIds.length} CARDS IN POOL</strong></>,
      extra: <button className="expedition__price" disabled={busy || glint < price * 5} onClick={() => buy(5)}>
        <strong><Glint amount={price * 5} /></strong><span>Open 5 packs</span>
      </button>,
    };
  });

  // Keep sold-out tiles in place so the next card never slides under a second click.
  const wares: Ware[] = selling ? selling.map(card => ({
    key: card.id, name: card.name, card, quantity: available(card), price: cardPrice(card) / 2,
    buy: () => trade(() => sellCampaignCard(card.id)),
  })) : [
    ...stock.singles.map(card => ({
      key: card.id, name: card.name, card, price: cardPrice(card),
      buy: () => trade(() => buySingle(card.id, stock.expiresAt)),
    })),
    ...packs,
    {
      key: 'sell', name: 'Card Sell', price: null, color: 'var(--ui-gold)',
      sample: <TraderCardStack card={inventory[0]} />,
      details: <><h3>Card Sell</h3><p>{inventory.reduce((sum, card) => sum + available(card), 0)} Cards available in your collection to sell.</p></>,
      disabled: !inventory.length,
      buy: () => setFade(current => current ?? 'sell'),
    },
  ];
  const sold = selling ? selling.filter(card => !available(card)).map(card => card.id)
    : purchases?.expiresAt === stock.expiresAt ? purchases.ids : [];

  return <main className="entity-page campaign-expedition">
    <section className="expedition">
      <div className="expedition__playbox">
        <section className="expedition__trader merchant" data-selling={!!selling || undefined} aria-label="Merchant">
          <h1 className="expedition__trader-plate" tabIndex={-1} autoFocus>{selling ? 'Card Sell' : 'Merchant'}</h1>
          {notice && <p className="merchant-notice settings-error" role="alert">{notice}</p>}
          <Fragment key={selling ? 'sell' : stock.expiresAt}>
            <TraderCounter wares={wares} glint={glint} sold={new Set(sold)}
              wallet={selling ? <SaleWallet balance={glint} /> : undefined}
              clock={<RotationClock expiresAt={stock.expiresAt} onExpire={startRotation} />}
              busy={busy} selling={!!selling} inspect={inspect} actions={
                <button className="deck-primary expedition__trader-leave" data-sound="select" disabled={busy}
                  onClick={selling ? () => setFade(current => current ?? 'shop') : onBack}>
                  {selling ? 'Back to shop' : 'Back to campaign'}
                </button>
              } />
          </Fragment>
        </section>
        {!!sales && selling && <div key={sales} className="merchant-sale-rim" aria-hidden="true" />}
      </div>
    </section>
    {inspected && <CardPreview card={inspected} onClose={() => inspect(null)} />}
    {fade && <dialog ref={curtain} className="merchant-fade" data-fade={fade === 'in' ? 'in' : 'out'}
      aria-label="Merchant" onCancel={event => event.preventDefault()}
      onAnimationEnd={() => {
        if (fade !== 'in') {
          const now = Date.now();
          if (fade === 'rotation' || now >= stock.expiresAt || now < stock.expiresAt - ROTATION_MS) {
            setStock(merchantStock(now));
          }
          if (fade === 'sell') {
            if (inventory.length) setSelling(inventory);
            setSales(0);
            setNotice('');
          } else if (fade === 'shop') {
            setSelling(null);
            setNotice('');
          }
          setFade('in');
        } else {
          curtain.current?.close();
          setFade(null);
        }
      }} />}
  </main>;
}
