export default function ChannelName({
  icon,
  text,
}: {
  icon: React.ReactNode;
  text: string;
}) {
  return (
    <>
      <span className="text-teal-600 font-semibold text-xl">{icon}</span>
      <h2 className="text-lg font-semibold text-teal-600">{text}</h2>
    </>
  );
}
