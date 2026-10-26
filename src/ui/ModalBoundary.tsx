import { useEffect, useRef, Children, isValidElement, cloneElement, type ReactElement, type ReactNode } from "react";

const activeShades = new Set<HTMLElement>();
const originalInert = new Map<HTMLElement, boolean>();
function updateBackground() {
  for (const [element, value] of originalInert) element.inert = value;
  originalInert.clear();
  const top = Array.from(document.querySelectorAll<HTMLElement>('.modal-shade')).filter(e => activeShades.has(e)).at(-1);
  if (!top) return;
  let node: HTMLElement = top;
  while (node.parentElement && node !== document.body) {
    for (const sibling of Array.from(node.parentElement.children)) {
      if (sibling !== node && sibling instanceof HTMLElement) {
        originalInert.set(sibling, sibling.inert); sibling.inert = true;
      }
    }
    node = node.parentElement;
  }
}

/** Shared keyboard and close protection for desktop dialogs. */
export function ModalBoundary({ children, onClose, preserveDraft = false, busy = false }: {
  children: ReactNode;
  onClose?: () => void;
  preserveDraft?: boolean;
  busy?: boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  const restoreFocus = useRef(document.activeElement as HTMLElement | null);
  const dirty = useRef(false);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const shade = root.current!;
    const previous = restoreFocus.current;
    const dialog = shade.firstElementChild as HTMLElement;
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    if (!dialog.hasAttribute("aria-label")) {
      dialog.setAttribute("aria-label", dialog.querySelector("h2")?.textContent || "对话框");
    }
    dialog.tabIndex = -1;
    activeShades.add(shade);
    updateBackground();
    const focusables = () => Array.from(shade.querySelectorAll<HTMLElement>(
      'button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]',
    )).filter((element) => element.getClientRects().length && !element.closest('[inert]'));
    if (!shade.contains(document.activeElement)) (focusables()[0] || dialog).focus();
    const handler = (event: KeyboardEvent) => {
      if (Array.from(document.querySelectorAll('.modal-shade')).at(-1) !== shade) return;
      if (event.defaultPrevented || event.isComposing) return;
      if (event.key === "Tab") {
        const items = focusables(), first = items[0], last = items.at(-1);
        if (!first) { event.preventDefault(); dialog.focus(); }
        else if (!shade.contains(document.activeElement) || (event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last)) {
          event.preventDefault(); (event.shiftKey ? last! : first).focus();
        }
      }
      if (event.key === "Escape") {
        if (shade.querySelector('select:open')) return;
        event.preventDefault(); event.stopImmediatePropagation();
        if (busyRef.current) return;
        if (closeRef.current) { closeRef.current(); return; }
        const button = Array.from(shade.querySelectorAll<HTMLButtonElement>('button')).find((b) =>
          /^(关闭|取消|放弃并关闭|关闭历史|关闭资料|关闭预览|关闭并保留草稿|取消删除)$/.test(b.textContent?.trim() || ''));
        button?.click();
      }
    };
    document.addEventListener('keydown', handler);
    return () => {
      document.removeEventListener('keydown', handler);
      activeShades.delete(shade);
      updateBackground();
      if(previous?.isConnected) previous.focus();
    };
  }, []);
  const withCloseState = (nodes: ReactNode): ReactNode => Children.map(nodes, (child) => {
    if (!isValidElement(child)) return child;
    const element = child as ReactElement<any>;
    const text = typeof element.props.children === 'string' ? element.props.children.trim() : '';
    const close = element.type === 'button' && /^(关闭|取消|放弃并关闭|关闭历史|关闭资料|关闭预览|关闭并保留草稿|取消删除)$/.test(text);
    return cloneElement(element, {
      ...(close ? { disabled: busy || element.props.disabled } : {}),
      ...(element.props.children ? { children: withCloseState(element.props.children) } : {}),
    });
  });
  return <div ref={root} className="modal-shade"
    onInputCapture={() => { dirty.current = true; }}
    onChangeCapture={() => { dirty.current = true; }}
    onClickCapture={(event) => {
      const button = (event.target as HTMLElement).closest('button');
      if (!button) return;
      const text = button.textContent?.trim() || '';
      if (!/^(关闭|取消|放弃并关闭|关闭历史|关闭资料|关闭预览|取消删除)$/.test(text)) return;
      if (busy) { event.preventDefault(); event.stopPropagation(); return; }
      if (preserveDraft && text === '关闭') return;
      const label = root.current?.firstElementChild?.getAttribute('aria-label') || '';
      if (/命令|删除|确认/.test(label)) return;
      if (!preserveDraft && !root.current?.querySelector('form') && !/工作流设置/.test(label)) return;
      if (dirty.current && !window.confirm('有未保存的修改。确定放弃修改并关闭？取消可继续编辑。')) {
        event.preventDefault(); event.stopPropagation();
      }
    }}>{withCloseState(children)}</div>;
}
