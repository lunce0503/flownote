import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '@/features/auth';
import { changeBook, listBooks, syncLibrary, type Book, type BookChange } from '@/features/library';
import { useWorkspaceTabs, useWorkspaceTabTitle } from '@/features/workspace';
import { useDocumentTitle } from '@/shared/lib/useDocumentTitle';
import BookReader from './BookReader';
import './library.css';

function WorkspaceBook({ owner, bookId }: { owner: string; bookId: string }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const tabs = useWorkspaceTabs();
  const updateTab = tabs?.updateTab;
  const initialPage = tabs?.tabs.find(tab => tab.path === pathname)?.page;
  const [book, setBook] = useState<Book | null>(null);
  const [error, setError] = useState('');
  useWorkspaceTabTitle(book?.title);
  useDocumentTitle('PDF', book?.title);

  useEffect(() => {
    let active = true;
    const load = async () => {
      let match = (await listBooks(owner)).find(item => item.id === bookId);
      if (active && !match) {
        await syncLibrary(owner, true);
        match = (await listBooks(owner)).find(item => item.id === bookId);
      }
      if (!active) return;
      if (match) setBook(match);
      else setError('이 PDF를 책장에서 찾을 수 없습니다.');
    };
    void load().catch(() => { if (active) setError('책장에서 PDF를 불러오지 못했습니다.'); });
    return () => { active = false; };
  }, [owner, bookId]);

  const change = useCallback(async (update: BookChange) => {
    setBook(await changeBook(owner, bookId, update));
  }, [owner, bookId]);
  const savePage = useCallback((page: number) => change({ type: 'page', page }), [change]);
  const rememberPage = useCallback((page: number) => updateTab?.(pathname, { page }), [pathname, updateTab]);

  return <div className="workspace-surface textbook-library workspace-pdf-reader">
    {book ? <BookReader book={book} owner={owner} initialPage={initialPage} onPageChange={rememberPage} back={() => navigate('/library', { state: { bookId } })}
      savePage={savePage} change={change} bookmark={page => { void change({ type: 'bookmark', page }).catch(() => setError('책갈피를 저장하지 못했습니다.')); }} /> : (
      <div className="workspace-pdf-message" role={error ? 'alert' : 'status'}>{error || 'PDF를 불러오는 중…'} {error && <Link to="/library">책장으로 돌아가기</Link>}</div>
    )}
    {book && error && <p role="alert">{error}</p>}
  </div>;
}

export default function WorkspacePdf() {
  const { bookId } = useParams();
  const { user } = useAuth();
  return user && bookId ? <WorkspaceBook key={`${user.id}:${bookId}`} owner={user.id} bookId={bookId} /> : null;
}
