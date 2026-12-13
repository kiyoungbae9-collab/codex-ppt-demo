import { useEffect, useMemo, useRef, useState } from 'react';
import { fontFaceCss, renderQuoteHtml, renderTechDetailHtml } from '@shared/quoteTemplate.js';

const SHEET_PX = 830; // 210mm + 여백

/** 공식 견적서 실시간 미리보기 — 서버 PDF 와 동일한 템플릿 */
export default function QuotePreview({ data, company, quoteNo, versionLabel, vatRate, minRows, doc = 'quote', watermark, issued = false }) {
  const wrap = useRef(null);
  const frame = useRef(null);
  const [scale, setScale] = useState(0.5);
  const [height, setHeight] = useState(1200);
  const html = useMemo(() => {
    const o = { data, company, quoteNo, versionLabel, vatRate, minRows, logoSrc: '/api/settings/logo', fontCss: fontFaceCss('/fonts/'), watermark, issued };
    return doc === 'detail' ? renderTechDetailHtml(o) : renderQuoteHtml(o);
  }, [data, company, quoteNo, versionLabel, vatRate, minRows, doc, watermark, issued]);

  useEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => setScale(Math.min(1.2, (el.clientWidth - 4) / SHEET_PX)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const measure = () => {
    const d = frame.current?.contentDocument;
    if (d?.body) setHeight(d.body.scrollHeight + 10);
  };
  useEffect(() => {
    const t = setTimeout(measure, 120);
    return () => clearTimeout(t);
  }, [html]);

  return (
    <div className="preview-wrap" ref={wrap}>
      <iframe
        ref={frame}
        title="견적서 미리보기"
        srcDoc={html}
        onLoad={measure}
        style={{ width: SHEET_PX, height, transform: `scale(${scale})` }}
      />
      <div style={{ height: height * scale - height }} />
    </div>
  );
}
