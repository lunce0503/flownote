import { ArrowUpRight, FilePlus2, FileText, Palette } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { WorkspaceFile } from '@/features/workspace';
import { LibraryIcon, PlannerIcon, WorkspaceIcon } from '@/shared/ui/featureIcons';

const destinations = [
    { label: '작업 공간', description: '노트와 캔버스 관리', href: '/canvas', icon: WorkspaceIcon },
    { label: '전공서 책장', description: 'PDF 모아 읽기', href: '/library', icon: LibraryIcon },
    { label: '플래너', description: '할 일과 일정 확인', href: '/planner', icon: PlannerIcon },
];

const createActions = [
    { kind: 'note', label: '새 노트', icon: FilePlus2 },
    { kind: 'canvas', label: '새 캔버스', icon: Palette },
] as const;

const recentDate = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric' });
export type RecentWork = { files: WorkspaceFile[]; loading: boolean; incomplete: boolean };

export function HomeView({ files, loading, incomplete }: RecentWork) {
    return (
        <main className="min-h-dvh bg-amber-50 text-stone-900">
            <div className="mx-auto flex w-full max-w-5xl flex-col gap-7 px-4 py-6 sm:gap-9 sm:px-8 sm:py-10">
                <header className="flex flex-wrap items-center justify-between gap-x-5 gap-y-4">
                    <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">홈</h1>
                    <div className="flex flex-wrap gap-2">
                        {createActions.map(({ kind, label, icon: Icon }) => (
                            <Link key={kind} to="/canvas" state={{ workspaceCreate: kind }}
                                className={`inline-flex min-h-11 items-center gap-2 rounded-lg border px-3.5 text-sm font-semibold transition-colors ${kind === 'note'
                                    ? 'border-stone-900 bg-stone-900 text-white hover:bg-stone-700'
                                    : 'border-stone-200 bg-white text-stone-900 hover:bg-stone-100'}`}>
                                <Icon size={18} aria-hidden="true" />{label}
                            </Link>
                        ))}
                    </div>
                </header>

                <section aria-labelledby="home-recent-work">
                    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
                        <h2 id="home-recent-work" className="text-xl font-bold">최근 작업</h2>
                        <Link to="/canvas" className="inline-flex items-center gap-1 rounded px-1 text-sm font-medium text-stone-600 hover:text-stone-950">
                            작업 공간 열기 <ArrowUpRight size={15} aria-hidden="true" />
                        </Link>
                    </div>
                    <div className="overflow-hidden rounded-xl border border-stone-200 bg-white" aria-busy={loading}>
                        {files.length > 0 && <ul className="divide-y divide-stone-100">
                            {files.map(file => {
                                const canvas = file.kind === 'canvas';
                                const Icon = canvas ? Palette : FileText;
                                const updatedAt = new Date(file.updated_at ?? file.created_at ?? '');
                                return (
                                    <li key={`${file.kind}:${file.id}`}>
                                        <Link to={`/${canvas ? 'canvas' : 'blog'}/${file.id}`}
                                            className="flex min-h-16 items-center gap-3 px-3.5 py-2 transition-colors hover:bg-stone-50 sm:px-4">
                                            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-stone-100 text-stone-700">
                                                <Icon size={18} aria-hidden="true" />
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate text-sm font-semibold">{file.title || '제목 없음'}</span>
                                                <span className="block text-xs text-stone-600">{canvas ? '캔버스' : '노트'}</span>
                                            </span>
                                            {!Number.isNaN(updatedAt.getTime()) && <time dateTime={updatedAt.toISOString()} className="shrink-0 text-xs text-stone-600">
                                                {recentDate.format(updatedAt)}
                                            </time>}
                                        </Link>
                                    </li>
                                );
                            })}
                        </ul>}
                        {files.length === 0 && <p role="status" className="px-4 py-6 text-sm text-stone-600">
                            {loading ? '최근 작업을 불러오는 중이에요.' : incomplete ? '최근 작업을 불러오지 못했어요.' : '노트나 캔버스를 만들면 최근 작업이 여기에 표시돼요.'}
                        </p>}
                        {files.length > 0 && incomplete && <p role="status" className="border-t border-stone-100 px-4 py-2 text-xs text-stone-600">
                            일부 작업을 불러오지 못했어요.
                        </p>}
                    </div>
                </section>

                <section aria-labelledby="workspace-destinations">
                    <h2 id="workspace-destinations" className="mb-3 text-xl font-bold">기능 바로가기</h2>
                    <div className="grid gap-2 sm:grid-cols-3">
                        {destinations.map(({ label, description, href, icon: Icon }) => (
                            <Link key={href} to={href} className="flex min-h-16 items-center gap-3 rounded-xl border border-stone-200 bg-white px-3.5 py-2 transition-colors hover:bg-stone-50">
                                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-stone-900 text-white">
                                    <Icon size={18} aria-hidden="true" />
                                </span>
                                <span className="min-w-0">
                                    <span className="block text-sm font-semibold">{label}</span>
                                    <span className="block text-xs text-stone-600">{description}</span>
                                </span>
                            </Link>
                        ))}
                    </div>
                </section>
            </div>
        </main>
    );
}
