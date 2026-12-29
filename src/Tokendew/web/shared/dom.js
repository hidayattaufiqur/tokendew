(() => {
  function el(tag, attributes = {}, ...children) {
    const node = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes)) {
      if (value === null || value === undefined || value === false) continue;
      node.setAttribute(name, value === true ? "" : value);
    }
    node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false && child !== ""));
    return node;
  }

  function sameKind(a, b) {
    return a.nodeType === b.nodeType && a.nodeName === b.nodeName && a.dataset?.key === b.dataset?.key;
  }

  function morph(current, next) {
    if (current.nodeType === Node.TEXT_NODE) {
      if (current.data !== next.data) current.data = next.data;
      return;
    }
    for (const { name } of [...current.attributes]) if (!next.hasAttribute(name)) current.removeAttribute(name);
    for (const { name, value } of next.attributes) {
      if (current.getAttribute(name) !== value) current.setAttribute(name, value);
    }
    morphChildren(current, [...next.childNodes]);
  }

  function morphChildren(parent, nextChildren) {
    const currentChildren = [...parent.childNodes];
    nextChildren.forEach((next, index) => {
      const current = currentChildren[index];
      if (!current) parent.append(next);
      else if (sameKind(current, next)) morph(current, next);
      else current.replaceWith(next);
    });
    currentChildren.slice(nextChildren.length).forEach((extra) => extra.remove());
  }

  window.Dom = { el, morphChildren };
})();
