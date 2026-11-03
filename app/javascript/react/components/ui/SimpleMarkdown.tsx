import React from "react";

// The small markdown subset of the organization welcome message (PCORE-259):
// paragraphs, "- " lists, **bold**, *italic*, `code` and [text](https://...)
// links. Everything else is plain text. Builds React elements, never HTML, so
// an owner can't inject markup.
const INLINE = /(\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|`([^`]+)`|\[([^\]]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\))/;

const renderInline = (text: string, keyPrefix: string): React.ReactNode[] => {
  const nodes: React.ReactNode[] = [];
  let rest = text;
  let index = 0;
  while (rest) {
    const match = INLINE.exec(rest);
    if (!match) {
      nodes.push(rest);
      break;
    }
    if (match.index > 0) nodes.push(rest.slice(0, match.index));
    const key = `${keyPrefix}-${index++}`;
    const [whole, , bold, italic, code, linkText, href] = match;
    if (bold !== undefined) nodes.push(<strong key={key}>{bold}</strong>);
    else if (italic !== undefined) nodes.push(<em key={key}>{italic}</em>);
    else if (code !== undefined)
      nodes.push(
        <code key={key} className="rounded bg-gray-100 px-1 text-[0.9em]">
          {code}
        </code>
      );
    else
      nodes.push(
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-parletto-plum underline"
        >
          {linkText}
        </a>
      );
    rest = rest.slice(match.index + whole.length);
  }
  return nodes;
};

const withLineBreaks = (lines: string[], keyPrefix: string) =>
  lines.flatMap((line, i) => [
    ...(i > 0 ? [<br key={`${keyPrefix}-br-${i}`} />] : []),
    ...renderInline(line, `${keyPrefix}-${i}`),
  ]);

const LIST_ITEM = /^\s*[-*]\s+/;

export const SimpleMarkdown: React.FC<{ text: string; className?: string }> = ({
  text,
  className,
}) => {
  const blocks = text.replace(/\r\n?/g, "\n").trim().split(/\n\s*\n/);
  return (
    <div className={className}>
      {blocks.map((block, b) => {
        const lines = block.split("\n");
        if (lines.every((line) => LIST_ITEM.test(line))) {
          return (
            <ul key={b} className="list-disc pl-5 my-2">
              {lines.map((line, i) => (
                <li key={i}>{renderInline(line.replace(LIST_ITEM, ""), `${b}-${i}`)}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={b} className="my-2 first:mt-0 last:mb-0">
            {withLineBreaks(lines, String(b))}
          </p>
        );
      })}
    </div>
  );
};
