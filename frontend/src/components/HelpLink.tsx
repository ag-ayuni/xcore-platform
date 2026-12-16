import { CircleHelp } from 'lucide-react';
import { Link } from 'react-router-dom';

/** “? Guide” button that opens the user guide at the matching section. */
export function HelpLink({
  section,
  label = 'Guide',
  newTab = false,
}: {
  section: string;
  label?: string;
  newTab?: boolean;
}) {
  return (
    <Link
      className="help-link"
      to={`/guide#${section}`}
      title="Open the user guide"
      target={newTab ? '_blank' : undefined}
      rel={newTab ? 'noopener' : undefined}
    >
      <CircleHelp size={15} /> {label}
    </Link>
  );
}
