import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

const components: React.ComponentProps<typeof ReactMarkdown>["components"] = {
  h1: ({ children }) => <h1 className="text-sm font-bold text-slate-100 mt-5 mb-2">{children}</h1>,
  h2: ({ children }) => <h2 className="text-sm font-semibold text-slate-200 mt-4 mb-1.5">{children}</h2>,
  h3: ({ children }) => <h3 className="text-xs font-semibold text-slate-300 mt-3 mb-1">{children}</h3>,
  p: ({ children }) => <p className="text-xs text-slate-400 leading-relaxed mb-2">{children}</p>,
  ul: ({ children }) => <ul className="list-disc list-inside space-y-0.5 mb-2">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal list-inside space-y-0.5 mb-2">{children}</ol>,
  li: ({ children }) => <li className="text-xs text-slate-400 [&>p]:inline [&>p]:mb-0">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold text-slate-200">{children}</strong>,
  em: ({ children }) => <em className="italic text-slate-300">{children}</em>,
  blockquote: ({ children }) => (
    <blockquote className="border-l-2 border-slate-600 pl-3 my-2 text-slate-500 italic">
      {children}
    </blockquote>
  ),
  table: ({ children }) => (
    <div className="overflow-x-auto my-3">
      <table className="w-full text-xs border-collapse">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="border-b border-slate-700">{children}</thead>,
  tbody: ({ children }) => <tbody className="divide-y divide-slate-800">{children}</tbody>,
  th: ({ children }) => (
    <th className="py-1.5 px-2 text-left font-medium text-slate-300 whitespace-nowrap">{children}</th>
  ),
  td: ({ children }) => (
    <td className="py-1.5 px-2 text-slate-400">{children}</td>
  ),
  tr: ({ children }) => <tr className="hover:bg-slate-800/40">{children}</tr>,
  hr: () => <hr className="border-slate-700 my-3" />,
  code: ({ children }) => (
    <code className="text-xs bg-slate-800 text-sky-300 px-1 py-0.5 rounded">{children}</code>
  ),
};

export default function MarkdownBody({ children }: { children: string }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
      {children}
    </ReactMarkdown>
  );
}
