import React from "react";

function renderInlineBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-bold text-slate-950 dark:text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <React.Fragment key={i}>{part}</React.Fragment>;
  });
}

/**
 * Renders structured Arabic/English legal and editorial documents into clean semantic HTML
 * (headings, paragraphs, bullet lists) without raw markdown syntax leaking to Googlebot or users.
 */
export function LegalDocumentView({ content }: { content: string }) {
  const lines = content.split(/\r?\n/);
  const nodes: React.ReactNode[] = [];
  let listItems: string[] = [];

  const flushList = (keyBase: number) => {
    if (listItems.length === 0) return;
    nodes.push(
      <ul
        key={`ul-${keyBase}`}
        className="list-disc list-inside space-y-2 ps-2 text-sm sm:text-base text-slate-700 dark:text-slate-300 leading-relaxed"
      >
        {listItems.map((item, idx) => (
          <li key={idx}>{renderInlineBold(item)}</li>
        ))}
      </ul>
    );
    listItems = [];
  };

  lines.forEach((rawLine, index) => {
    const line = rawLine.trim();
    if (!line) {
      flushList(index);
      return;
    }

    if (line.startsWith("- ") || line.startsWith("• ")) {
      listItems.push(line.slice(2).trim());
      return;
    }

    flushList(index);

    if (line.startsWith("# ")) {
      nodes.push(
        <h2
          key={`h1-${index}`}
          className="text-xl sm:text-2xl font-extrabold text-slate-950 dark:text-white pt-4"
        >
          {renderInlineBold(line.slice(2).trim())}
        </h2>
      );
      return;
    }

    if (line.startsWith("## ")) {
      nodes.push(
        <h2
          key={`h2-${index}`}
          className="text-lg sm:text-xl font-extrabold text-slate-950 dark:text-white pt-5 border-t border-slate-100 dark:border-white/10"
        >
          {renderInlineBold(line.slice(3).trim())}
        </h2>
      );
      return;
    }

    if (line.startsWith("### ")) {
      nodes.push(
        <h3
          key={`h3-${index}`}
          className="text-base sm:text-lg font-bold text-purple-800 dark:text-cyan-300 pt-3"
        >
          {renderInlineBold(line.slice(4).trim())}
        </h3>
      );
      return;
    }

    // Numbered section heading such as "1. مقدمة" or "12. ملفات تعريف الارتباط"
    if (/^\d+\.\s+/.test(line) && line.length <= 95 && !line.endsWith(".")) {
      nodes.push(
        <h2
          key={`num-h2-${index}`}
          className="text-lg sm:text-xl font-extrabold text-slate-950 dark:text-white pt-5 border-t border-slate-100 dark:border-white/10"
        >
          {renderInlineBold(line)}
        </h2>
      );
      return;
    }

    nodes.push(
      <p
        key={`p-${index}`}
        className="text-sm sm:text-base leading-relaxed text-slate-700 dark:text-slate-300"
      >
        {renderInlineBold(line)}
      </p>
    );
  });

  flushList(lines.length);

  return <div className="space-y-3.5">{nodes}</div>;
}
