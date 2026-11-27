const KEYS: readonly [keys: string, action: string][] = [
  ['Up, Down', 'move the selection (also k, j)'],
  ['1 to 9', 'select an item by its number; type 1 then 2 for item 12'],
  ['Enter, Right', 'open the selected item'],
  ['Backspace, Left', 'go back (also u)'],
  ['/', 'search: open the menu’s search item'],
  ['g', 'go to a selector, or paste an https:// address'],
  ['m', 'main menu'],
  ['w', 'show or hide the wire text'],
  ['Home, End', 'first or last item'],
  ['Esc', 'close a prompt or panel'],
  ['?', 'show or hide these keys'],
];

export function KeyHelp({ id }: { id: string }) {
  return (
    <section className="keyhelp" id={id} aria-label="Keys">
      <dl>
        {KEYS.map(([keys, action]) => (
          <div key={keys}>
            <dt>
              <kbd>{keys}</kbd>
            </dt>
            <dd>{action}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
