import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { AlertCircle, ArrowLeft, ArrowRight, CircleX, ExternalLink, Globe2, LoaderCircle, RefreshCw, Search, X } from "lucide-react";
import { performSearch } from "./api";
import type { SearchResponseData } from "./types";
import { useSystemHealth } from "./SystemPanels";

export function BrowserPanel() {
  const [address, setAddress] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [targetUrl, setTargetUrl] = useState("");
  const [searchStatus, setSearchStatus] = useState<"idle" | "loading" | "success" | "no_results" | "unconfigured" | "error">("idle");
  const [searchResponse, setSearchResponse] = useState<SearchResponseData | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Stale request guard and cancellation
  const currentRequestIdRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, []);

  const runSearch = useCallback(async (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed) return;

    // Check if input is a direct external URL
    const isUrl = /^(https?:\/\/|www\.)/i.test(trimmed) || (/^[a-z0-9.-]+\.[a-z]{2,}(\/.*)?$/i.test(trimmed) && !trimmed.includes(" "));
    if (isUrl) {
      let url = trimmed;
      try {
        url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`).toString();
      } catch {
        url = trimmed;
      }
      setTargetUrl(url);
      setSearchStatus("idle");
      setSearchResponse(null);
      setErrorMessage(null);
      return;
    }

    setTargetUrl("");
    setActiveQuery(trimmed);

    // Stale request guard: cancel prior in-flight search and increment request counter
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqId = ++currentRequestIdRef.current;

    setSearchStatus("loading");
    setErrorMessage(null);

    try {
      const response = await performSearch(trimmed, controller.signal);
      // Ignore if a newer search query was initiated in the meantime
      if (reqId !== currentRequestIdRef.current) return;

      setSearchResponse(response);
      if (response.status === "unconfigured") {
        setSearchStatus("unconfigured");
        setErrorMessage(response.error || "Search provider is not configured. Missing API credentials.");
      } else if (response.status === "error" || response.status === "rate_limited") {
        setSearchStatus("error");
        setErrorMessage(response.error || `Search failed with status: ${response.status}`);
      } else if (response.status === "no_results" || !response.results || response.results.length === 0) {
        setSearchStatus("no_results");
      } else {
        setSearchStatus("success");
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") {
        return;
      }
      if (reqId !== currentRequestIdRef.current) return;
      setSearchStatus("error");
      setErrorMessage(error instanceof Error ? error.message : "Search request failed.");
    }
  }, []);

  // Navigation history of what was actually searched / opened, so Back and Forward really re-run earlier entries.
  const [history, setHistory] = useState<string[]>([]);
  const [cursor, setCursor] = useState(-1);
  const go = (entry: string, record = true) => {
    const trimmed = entry.trim();
    if (!trimmed) return;
    setAddress(trimmed);
    void runSearch(trimmed);
    if (record) { setHistory((current) => [...current.slice(0, cursor + 1), trimmed]); setCursor((current) => current + 1); }
  };
  const step = (delta: number) => {
    const next = cursor + delta;
    if (next < 0 || next >= history.length) return;
    setCursor(next);
    go(history[next], false);
  };
  const { health, error: healthError } = useSystemHealth(60000);
  const searchItem = health?.items.find((item) => item.id === "search");
  // Results (or a definite search outcome) are the best evidence the service works, so never keep saying "Checking" after one.
  const searchLine = searchStatus === "success" || searchStatus === "no_results" ? (searchResponse?.provider ? `Search ready · ${searchResponse.provider}` : "Search ready")
    : searchStatus === "error" || searchStatus === "unconfigured" ? (searchItem ? `Search limited · ${searchItem.detail}` : "Search unavailable")
    : !searchItem ? (healthError ? "Search status unknown (health report unavailable)" : "Checking the search service…")
    : searchItem.status === "off" ? "No search provider is configured on the server" : searchItem.status === "ok" ? `Search ready · ${searchItem.detail}` : `Search limited · ${searchItem.detail}`;

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    go(address);
  };

  const handleReset = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    currentRequestIdRef.current++;
    setAddress("");
    setActiveQuery("");
    setTargetUrl("");
    setSearchStatus("idle");
    setSearchResponse(null);
    setErrorMessage(null);
  };

  return (
    <div className="browser-surface">
      <div className="browser-toolbar">
        <button className="browser-control" aria-label="Back" title="Back" disabled={cursor <= 0} onClick={() => step(-1)}><ArrowLeft size={16} /></button>
        <button className="browser-control" aria-label="Forward" title="Forward" disabled={cursor >= history.length - 1} onClick={() => step(1)}><ArrowRight size={16} /></button>
        <button
          className="browser-control"
          aria-label="Reload"
          onClick={() => activeQuery ? void runSearch(activeQuery) : handleReset()}
          title="Reload search"
        >
          <RefreshCw size={13} className={searchStatus === "loading" ? "spin" : ""} />
        </button>
        <form className="browser-address-form" onSubmit={handleSubmit}>
          <Search size={14} />
          <input
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            placeholder="Search web or enter query..."
            aria-label="Search web or enter query"
          />
          {searchStatus === "loading" ? (
            <button type="button" onClick={handleReset} aria-label="Cancel search" title="Cancel search">
              <X size={13} />
            </button>
          ) : (
            <button type="submit" aria-label="Run search"><ArrowRight size={14} /></button>
          )}
        </form>
        {targetUrl && (
          <a className="browser-control external-control" href={targetUrl} target="_blank" rel="noreferrer" title="Open destination in new tab">
            <ExternalLink size={14} />
          </a>
        )}
      </div>

      <div className={`browser-connection browser-connection-${searchStatus === "success" || searchStatus === "no_results" ? "ok" : searchItem?.status ?? "off"}`} role="status">
        <span className="connection-dot" />
        <span>{searchLine}</span>
      </div>

      {targetUrl ? (
        <div className="browser-page-state">
          <div className="browser-page-icon"><Globe2 size={24} /></div>
          <span className="eyebrow">DIRECT URL DESTINATION</span>
          <h2>Open external web page</h2>
          <p>You entered a direct URL destination. Use the button below to view the external site in a new tab.</p>
          <a href={targetUrl} target="_blank" rel="noreferrer" className="primary-button browser-open-link">
            Open destination in new tab <ExternalLink size={14} />
          </a>
          <div className="browser-target">
            <span>Requested URL</span>
            <code>{targetUrl}</code>
          </div>
        </div>
      ) : searchStatus === "loading" ? (
        <div className="browser-state-box">
          <span className="browser-empty-icon"><LoaderCircle size={22} className="spin" /></span>
          <span className="eyebrow">QUERY IN PROGRESS</span>
          <h2>Searching the web...</h2>
          <p>Querying search service for <strong>"{activeQuery}"</strong>. Real search results will appear here shortly.</p>
        </div>
      ) : searchStatus === "unconfigured" ? (
        <div className="browser-state-box">
          <span className="browser-page-icon"><AlertCircle size={22} /></span>
          <span className="eyebrow">SEARCH CONFIGURATION REQUIRED</span>
          <h2>Search Provider Not Configured</h2>
          <p>{errorMessage || "The configured search provider requires API credentials that are not set on the server."}</p>
          <div className="browser-connect-state" style={{ marginBottom: "14px" }}>
            <span className="connection-dot" />
            <span>
              <strong>Provider status</strong>
              <small>{searchResponse?.provider || "unconfigured"}</small>
            </span>
            <span className="browser-not-ready">MISSING KEYS</span>
          </div>
          <button type="button" className="browser-retry-btn" onClick={() => void runSearch(activeQuery)}>
            Retry Search
          </button>
        </div>
      ) : searchStatus === "error" ? (
        <div className="browser-state-box">
          <span className="browser-page-icon" style={{ color: "#c75c5c", borderColor: "#f2d3d3", background: "#fcf2f2" }}>
            <CircleX size={22} />
          </span>
          <span className="eyebrow">SEARCH FAILED</span>
          <h2>Search Request Error</h2>
          <p>{errorMessage || "An unexpected error occurred while communicating with the search backend."}</p>
          <button type="button" className="browser-retry-btn" onClick={() => void runSearch(activeQuery)}>
            Retry Search
          </button>
        </div>
      ) : searchStatus === "no_results" ? (
        <div className="browser-state-box">
          <span className="browser-empty-icon"><Search size={22} /></span>
          <span className="eyebrow">NO MATCHES FOUND</span>
          <h2>No Search Results</h2>
          <p>No web results were returned for <strong>"{activeQuery}"</strong>. Try rephrasing your search query or using more general terms.</p>
        </div>
      ) : searchStatus === "success" && searchResponse ? (
        <div className="browser-search-container">
          <div className="browser-search-header">
            <div className="browser-search-badges">
              <span className="browser-badge-raw">RAW EXTERNAL SEARCH RESULTS</span>
              <span className="browser-badge-provider">Source: {searchResponse.provider}</span>
              <span className="tab-count">{searchResponse.results.length} result(s)</span>
            </div>
            <small style={{ color: "#8a979f", fontSize: "12px" }}>Untrusted web data · Not AI summary</small>
          </div>
          <div className="browser-results-scroll">
            {searchResponse.results.map((item, idx) => (
              <article key={`${item.url}-${idx}`} className="browser-result-card">
                <a href={item.url} target="_blank" rel="noreferrer" className="browser-result-title" title="Open source page in new tab">
                  <span>{item.title}</span>
                  <ExternalLink size={12} style={{ flexShrink: 0, marginTop: "2px" }} />
                </a>
                <span className="browser-result-url">{item.url}</span>
                <p className="browser-result-snippet">{item.snippet || "No snippet available for this result."}</p>
                <div className="browser-result-meta">
                  <span>Provider: {item.source}</span>
                  {item.timestamp && <span>· Published: {item.timestamp}</span>}
                </div>
              </article>
            ))}
          </div>
        </div>
      ) : (
        <div className="browser-empty-state">
          <span className="browser-empty-icon"><Globe2 size={20} /></span>
          <span className="eyebrow">CHIRO IN-APP SEARCH</span>
          <h2>Research Alongside Your Task</h2>
          <p>Submit queries to retrieve live, structured web search results, inspect real sources, and provide factual context.</p>
          <div className="browser-empty-steps">
            <span><i>1</i> Enter a topic or question in the address bar</span>
            <span><i>2</i> View structured results, snippets, and verified source links</span>
            <span><i>3</i> Click any source to open the external reference</span>
          </div>
        </div>
      )}
    </div>
  );
}

