import { useId, useRef, type CSSProperties, type FormEvent, type MouseEvent } from 'react';
import type { MenuItem } from '@gopherhole/core';
import { classifyItem, externalUrl, hostname, itemNumbers } from '../lib/menu';
import { hrefFor, isPlainClick } from './Header';

export interface MenuScreenProps {
  readonly items: readonly MenuItem[];
  readonly selected: number | null;
  /** Index of the type 7 item whose search prompt is open. */
  readonly promptAt: number | null;
  readonly onOpen: (index: number) => void;
  readonly onFocusItem: (index: number) => void;
  readonly onSearch: (index: number, text: string) => void;
  readonly onCancelPrompt: () => void;
}

/** Item rows in the style of a 1990s Gopher client: pointer, number, type tag, title. */
export function MenuScreen({
  items,
  selected,
  promptAt,
  onOpen,
  onFocusItem,
  onSearch,
  onCancelPrompt,
}: MenuScreenProps) {
  const numbers = itemNumbers(items);
  return (
    <ul className="menu reveal" aria-label="Menu items">
      {items.map((item, index) => {
        const cls = classifyItem(item);
        const number = numbers[index] ?? null;
        const isSelected = index === selected;
        const style = { '--i': index } as CSSProperties;
        const body = (
          <>
            <span className="ptr" aria-hidden="true">
              {isSelected ? '-->' : ''}
            </span>
            <span className="num">{number === null ? '' : `${String(number)}.`}</span>
            <span className="tag" aria-hidden="true">
              {cls.tag}
            </span>
            <span className="title">
              {cls.spoken === '' ? null : <span className="sr-only">{cls.spoken}: </span>}
              {item.display === '' ? ' ' : item.display}
              {cls.kind === 'external' ? <ExternalHost item={item} /> : null}
            </span>
          </>
        );
        const common = {
          className: 'item',
          'data-menu-item': '',
          'data-index': index,
          tabIndex: isSelected ? 0 : -1,
          onFocus: () => onFocusItem(index),
        };
        let row;
        if (!cls.selectable) {
          row = <div className="line">{body}</div>;
        } else if (cls.kind === 'search') {
          row = (
            <button
              type="button"
              {...common}
              aria-expanded={promptAt === index}
              onClick={() => onOpen(index)}
            >
              {body}
            </button>
          );
        } else if (cls.kind === 'external') {
          row = (
            <a {...common} href={externalUrl(item) ?? undefined} target="_blank" rel="noopener noreferrer">
              {body}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          );
        } else {
          row = (
            <a
              {...common}
              href={hrefFor({ view: 'browse', selector: item.selector })}
              onClick={(event: MouseEvent) => {
                if (!isPlainClick(event)) return;
                event.preventDefault();
                onOpen(index);
              }}
            >
              {body}
            </a>
          );
        }
        return (
          <li
            key={index}
            className={`row kind-${cls.kind}`}
            data-selected={isSelected ? '' : undefined}
            style={style}
          >
            {row}
            {promptAt === index ? (
              <SearchPrompt
                title={item.display}
                onSubmit={(text) => onSearch(index, text)}
                onCancel={onCancelPrompt}
              />
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function ExternalHost({ item }: { item: MenuItem }) {
  const url = externalUrl(item);
  const host = url === null ? '' : hostname(url);
  return host === '' ? null : <span className="host"> ({host})</span>;
}

function SearchPrompt({
  title,
  onSubmit,
  onCancel,
}: {
  title: string;
  onSubmit: (text: string) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = input.current?.value ?? '';
    if (text.trim() === '') {
      input.current?.focus();
      return;
    }
    onSubmit(text);
  };
  return (
    <form className="prompt" role="search" aria-label={title} onSubmit={submit}>
      <label htmlFor={id}>Words to search for</label>
      <span className="prompt-field">
        <input
          id={id}
          ref={input}
          type="text"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          autoFocus
          required
        />
        <button type="submit" className="btn">
          Search
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </span>
    </form>
  );
}
