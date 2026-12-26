(function () {
  "use strict";
  const text = value => typeof value === "string" ? value.trim() : "";
  const key = value => text(value).toLowerCase();
  const values = value => [...new Set((Array.isArray(value) ? value : [value]).map(text).filter(Boolean))];

  function safeUrl(value) {
    try {
      const url = new URL(text(value));
      return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : "";
    } catch (_) { return ""; }
  }

  function validDate(value) {
    const date = text(value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = new Date(date + "T00:00:00Z");
    return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === date;
  }

  function normalizeRecord(record) {
    const r = record && typeof record === "object" ? record : {};
    return {...r, name: text(r.name), country: text(r.country), cc: text(r.cc),
      accs: values(r.accs || r.accreditation_body), scopes: values(r.scopes || r.scope),
      status: text(r.status) || "Unknown", evidence: safeUrl(r.evidence), site: safeUrl(r.site)};
  }

  function isReviewedRecord(record) {
    const r = normalizeRecord(record);
    return r.reviewStatus === "approved" && Boolean(text(r.reviewedBy)) &&
      Boolean(r.name && r.country && r.evidence) && r.accs.length > 0 &&
      r.scopes.length > 0 && validDate(r.lastVerified);
  }

  async function loadDataset(fetcher) {
    const response = await fetcher("data/index.json");
    if (!response.ok) throw new Error("Dataset request failed (HTTP " + response.status + ").");
    const records = await response.json();
    if (!Array.isArray(records)) throw new Error("The directory dataset is invalid.");
    return records.map(normalizeRecord);
  }

  function filterRecords(records, filters = {}) {
    const query = key(filters.query);
    return records.filter(r => {
      if (filters.country && key(r.country) !== key(filters.country)) return false;
      if (filters.body && !r.accs.some(v => key(v) === key(filters.body))) return false;
      if (filters.status && key(r.status) !== key(filters.status)) return false;
      if (filters.scope && !r.scopes.some(v => key(v) === key(filters.scope))) return false;
      return !query || key([r.name, r.country, ...r.accs, ...r.scopes].join(" ")).includes(query);
    });
  }

  function node(doc, tag, content, className) {
    const element = doc.createElement(tag);
    if (content !== undefined) element.textContent = content;
    if (className) element.className = className;
    return element;
  }

  function buildOptions(doc, select, options, label) {
    select.replaceChildren();
    const all = node(doc, "option", label);
    all.value = "";
    select.appendChild(all);
    [...new Set(options)].filter(Boolean).sort((a, b) => a.localeCompare(b)).forEach(value => {
      const option = node(doc, "option", value);
      option.value = value;
      select.appendChild(option);
    });
  }

  function renderList(records, container, doc) {
    container.replaceChildren();
    records.forEach(r => {
      const card = node(doc, "article", undefined, "hcb-card");
      card.appendChild(node(doc, "h2", r.name));
      [["Country", r.country], ["Authority", r.accs.join(", ")],
        ["Recorded status", r.status], ["Scope", r.scopes.join(", ")],
        ["Last verified", r.lastVerified]].forEach(([label, value]) => {
        const row = node(doc, "p");
        row.appendChild(node(doc, "strong", label + ": "));
        row.appendChild(doc.createTextNode(text(value) || "Unknown"));
        card.appendChild(row);
      });
      [["Authority evidence", r.evidence], ["Body website", r.site]].forEach(([label, url]) => {
        if (!safeUrl(url)) return;
        const link = node(doc, "a", label);
        link.href = safeUrl(url);
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        const row = node(doc, "p");
        row.appendChild(link);
        card.appendChild(row);
      });
      container.appendChild(card);
    });
  }

  async function init(doc, fetcher) {
    const controls = {
      country: doc.querySelector("#filter-country"), body: doc.querySelector("#filter-body"),
      status: doc.querySelector("#filter-status"), scope: doc.querySelector("#filter-scope"),
      query: doc.querySelector("#filter-query")
    };
    const container = doc.querySelector("#results");
    const message = doc.querySelector("#directory-message");
    const notice = doc.querySelector("#review-notice");
    const retry = doc.querySelector("#retry-loading");
    let data = [];

    function update() {
      const filtered = filterRecords(data, Object.fromEntries(
        Object.entries(controls).map(([name, control]) => [name, control.value])));
      renderList(filtered, container, doc);
      message.textContent = !data.length ? "No reviewed HCB records are available yet." :
        !filtered.length ? "No reviewed records match these filters." :
        filtered.length + " reviewed record" + (filtered.length === 1 ? "" : "s") + " shown.";
    }

    async function reload() {
      message.setAttribute("role", "status");
      message.textContent = "Loading directory…";
      retry.hidden = true;
      notice.textContent = "";
      container.replaceChildren();
      Object.values(controls).forEach(control => { control.disabled = true; });
      try {
        const loaded = await loadDataset(fetcher);
        data = loaded.filter(isReviewedRecord);
        const pending = loaded.length - data.length;
        notice.textContent = pending ? pending + " imported record" +
          (pending === 1 ? " is" : "s are") +
          " awaiting evidence review and excluded from these results. An absent result does not establish non-recognition." : "";
        buildOptions(doc, controls.country, data.map(r => r.country), "All countries");
        buildOptions(doc, controls.body, data.flatMap(r => r.accs), "All authorities");
        buildOptions(doc, controls.status, data.map(r => r.status), "All recorded statuses");
        buildOptions(doc, controls.scope, data.flatMap(r => r.scopes), "All scopes");
        Object.values(controls).forEach(control => { control.disabled = !data.length; });
        update();
      } catch (error) {
        data = [];
        message.setAttribute("role", "alert");
        message.textContent = "The directory could not be loaded. Please retry. This does not indicate that a body lacks recognition.";
        retry.hidden = false;
      }
    }

    Object.values(controls).forEach(control => control.addEventListener(
      control === controls.query ? "input" : "change", update));
    retry.addEventListener("click", reload);
    await reload();
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {safeUrl, validDate, normalizeRecord, isReviewedRecord, loadDataset, filterRecords, renderList, init};
  } else if (typeof document !== "undefined") {
    init(document, window.fetch.bind(window));
  }
})();
