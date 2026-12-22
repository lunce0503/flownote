import { useEffect, useState } from 'react';
import { getNoteSummaries } from '@/entities/blog';
import { getCanvasDocuments } from '@/entities/canvas';
import { useAuth } from '@/features/auth';
import { workspaceFiles } from '@/features/workspace';
import { HomeView, type RecentWork } from '@/pages/HomePage/HomeView';

function RecentHome() {
    const [recent, setRecent] = useState<RecentWork>({ files: [], loading: true, incomplete: false });

    useEffect(() => {
        const controller = new AbortController();
        void Promise.allSettled([getCanvasDocuments(), getNoteSummaries(controller.signal)]).then(([canvases, notes]) => {
            if (controller.signal.aborted) return;
            const files = workspaceFiles(
                canvases.status === 'fulfilled' ? canvases.value : [],
                notes.status === 'fulfilled' ? notes.value : [],
                [], [], 'recent', '', 'all',
            ).slice(0, 5);
            setRecent({ files, loading: false, incomplete: canvases.status === 'rejected' || notes.status === 'rejected' });
        });
        return () => controller.abort();
    }, []);

    return <HomeView {...recent} />;
}

export default function Home() {
    const { user, isAuthenticated } = useAuth();
    return isAuthenticated && user
        ? <RecentHome key={user.id} />
        : <HomeView files={[]} loading={false} incomplete={false} />;
}
