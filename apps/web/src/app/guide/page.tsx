import { GuidePanel } from '@/components/GuidePanel';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000';

export default function GuidePage() {
  return (
    <div className="min-h-screen bg-[#f7f8fa] text-zinc-900">
      <GuidePanel apiBase={API_BASE} />
    </div>
  );
}
