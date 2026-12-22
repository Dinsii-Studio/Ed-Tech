/**
 * Minimal DOM double for page tests. The Student App has no DOM dependency;
 * this implements only what the English page uses (createElement, className,
 * textContent, append, replaceChildren, attributes, click listeners) plus
 * simple selectors for assertions. It records every element created so tests
 * can prove that no iframe, input or form is ever made.
 */

class FakeText {
  constructor(data) {
    this.data = String(data);
    this.parentNode = null;
  }

  get textContent() {
    return this.data;
  }
}

export class FakeElement {
  constructor(tagName, ownerDocument = null) {
    this.ownerDocument = ownerDocument;
    this.tagName = tagName.toUpperCase();
    this.tabIndex = undefined;
    this.childNodes = [];
    this.parentNode = null;
    this.attributes = new Map();
    this.listeners = new Map();
    this.className = '';
    this.type = '';
    this.disabled = false;
    this.hidden = false;
  }

  get children() {
    return this.childNodes.filter((node) => node instanceof FakeElement);
  }

  get classes() {
    return this.className.split(/\s+/).filter(Boolean);
  }

  append(...nodes) {
    for (const value of nodes) {
      const node = value instanceof FakeElement || value instanceof FakeText ? value : new FakeText(value);
      if (node.parentNode) {
        node.parentNode.childNodes = node.parentNode.childNodes.filter((child) => child !== node);
      }
      node.parentNode = this;
      this.childNodes.push(node);
    }
  }

  replaceChildren(...nodes) {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    this.append(...nodes);
  }

  get textContent() {
    return this.childNodes.map((node) => node.textContent).join('');
  }

  set textContent(value) {
    this.replaceChildren();
    if (value !== '' && value !== null && value !== undefined) this.append(String(value));
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(name);
  }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(listener);
  }

  /** True when the element is inside its document's body, as in a real DOM. */
  get isConnected() {
    const body = this.ownerDocument?.body;
    for (let node = this; node; node = node.parentNode) {
      if (node === body) return true;
    }
    return false;
  }

  /**
   * Like a real DOM: only a connected element that is natively focusable
   * (button) or has a tabIndex can take focus.
   */
  focus() {
    const focusable = this.tagName === 'BUTTON' || Number.isInteger(this.tabIndex);
    if (this.ownerDocument && this.isConnected && focusable && !this.disabled) {
      this.ownerDocument.activeElement = this;
    }
  }

  click() {
    if (this.disabled) return;
    for (const listener of this.listeners.get('click') ?? []) listener({ type: 'click', target: this });
  }

  *descendants() {
    for (const child of this.children) {
      yield child;
      yield* child.descendants();
    }
  }

  /** Compound selectors only: tag, .class, [attr] and [attr="value"], no combinators. */
  querySelectorAll(selector) {
    const match = compile(selector);
    return [...this.descendants()].filter(match);
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

function compile(selector) {
  const pattern = /^([a-z0-9]+)?((?:\.[\w-]+)*)((?:\[[\w-]+(?:="[^"]*")?\])*)$/i;
  const parts = selector.trim().match(pattern);
  if (!parts) throw new Error(`Unsupported selector: ${selector}`);
  const [, tag, classPart, attrPart] = parts;
  const classes = classPart ? classPart.slice(1).split('.') : [];
  const attrs = [...attrPart.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].map(([, name, value]) => [name, value]);
  return (node) => (!tag || node.tagName === tag.toUpperCase())
    && classes.every((name) => node.classes.includes(name))
    && attrs.every(([name, value]) => (value === undefined
      ? node.hasAttribute(name)
      : node.getAttribute(name) === value));
}

export function createFakeDocument() {
  const created = [];
  let active = null;
  const doc = {
    created,
    /** As in a browser: a focused element that leaves the document hands focus back to body. */
    get activeElement() {
      return active?.isConnected ? active : doc.body;
    },
    set activeElement(node) {
      active = node;
    },
    createElement(tagName) {
      const node = new FakeElement(tagName, doc);
      created.push(node.tagName);
      return node;
    },
  };
  doc.body = new FakeElement('body', doc);
  return doc;
}

/** All text in a subtree, whitespace collapsed. */
export function text(node) {
  return node.textContent.replace(/\s+/g, ' ').trim();
}

/** Every attribute value in a subtree, for leak checks. */
export function attributeValues(node) {
  return [node, ...node.descendants()].flatMap((element) => [...element.attributes.values()]);
}
