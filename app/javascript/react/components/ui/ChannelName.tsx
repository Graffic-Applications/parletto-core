export default function ChannelName({
  icon,
  text,
}: {
  icon: React.ReactNode;
  text: string;
}) {
  return (
    <>
      <span className="text-parletto-plum font-semibold text-xl">{icon}</span>
      <h2 className="text-lg font-semibold text-parletto-plum">{text}</h2>
    </>
  );
}
