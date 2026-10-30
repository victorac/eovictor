// Click-to-copy with a small "Copied" pill that pops up next to the element.
// The trigger's parent is the positioning host (it gets `.copy-host`); the pill
// is created here so every copy button looks and behaves the same. Styles are in
// styles/globals.css (.copy-toast).

const CHECK =
  '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M3 8.6l3.1 3.1L13 4.6"></path></svg>';

export function copyOnClick(
  trigger: HTMLElement,
  text: string,
  opts: { below?: boolean; fallbackHref?: string } = {},
) {
  const host = trigger.parentElement!;
  host.classList.add("copy-host");

  const toast = document.createElement("span");
  toast.className = "copy-toast" + (opts.below ? " copy-toast--below" : "");
  toast.setAttribute("role", "status");
  toast.setAttribute("aria-live", "polite");
  toast.innerHTML = `${CHECK}<span class="copy-toast__text"></span>`; // static markup only
  const label = toast.querySelector<HTMLElement>(".copy-toast__text")!;
  host.append(toast);

  let hide = 0;
  trigger.addEventListener("click", async (e) => {
    e.preventDefault();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // can't copy: let a link do what it normally does
      if (opts.fallbackHref) location.href = opts.fallbackHref;
      return;
    }
    label.textContent = "Copied";
    toast.classList.add("is-on");
    clearTimeout(hide);
    hide = window.setTimeout(() => toast.classList.remove("is-on"), 1800);
  });
}
