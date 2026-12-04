import { ChangeEvent, useRef, useState } from 'react';
import { createLocalBackup, parseLocalBackup, restoreLocalBackup } from './localDataBackup';

const downloadBackup = (payload: unknown, suffix = ''): void => {
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `dalgeul-local-backup${suffix}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};

const readBlobAsText = (file: File): Promise<string> => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('백업 파일을 문자 형식으로 읽지 못했습니다.'));
    reader.onerror = () => reject(new Error('백업 파일을 읽지 못했습니다.'));
    reader.readAsText(file);
});

const itemCount = (raw: string | undefined, key: string): number | null => {
    if (!raw) return null;
    try {
        const value: unknown = JSON.parse(raw);
        if (Array.isArray(value)) return value.length;
        if (!value || typeof value !== 'object') return null;
        const record = value as Record<string, unknown>;
        if (key === 'transactions' && Array.isArray(record.transactions)) return record.transactions.length;
        if (key === 'items' && Array.isArray(record.items)) return record.items.length;
        if (key === 'budgets' && record.budgets && typeof record.budgets === 'object') return Object.keys(record.budgets).length;
        return null;
    } catch { return null; }
};

export default function LocalDataBackupControls() {
    const fileRef = useRef<HTMLInputElement>(null);
    const [message, setMessage] = useState('');
    const [pendingBackup, setPendingBackup] = useState<ReturnType<typeof parseLocalBackup> | null>(null);

    const exportCurrent = () => {
        try {
            downloadBackup(createLocalBackup());
            setMessage('이 브라우저의 로컬 데이터를 JSON 파일로 내보냈습니다. 안전한 위치에 보관하세요.');
        } catch (error) {
            setMessage(error instanceof Error ? error.message : '백업 파일을 만들지 못했습니다.');
        }
    };

    const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        setPendingBackup(null);
        if (!file) return;
        try {
            if (file.size > 20 * 1024 * 1024) throw new Error('백업 파일은 20MB 이하만 가져올 수 있습니다.');
            const parsed = parseLocalBackup(JSON.parse(await readBlobAsText(file)));
            setPendingBackup(parsed);
            const keys = Object.keys(parsed.data);
            const transactions = itemCount(parsed.data.transactions, 'transactions');
            const recurring = itemCount(parsed.data.fixedExpenses, 'items');
            setMessage(`검증 완료: ${keys.length}개 로컬 데이터 묶음${transactions === null ? '' : `, 거래 ${transactions}건`}${recurring === null ? '' : `, 정기 항목 ${recurring}건`}. 복원은 현재 로컬 데이터를 백업 파일 내용으로 교체합니다.`);
        } catch (error) {
            setMessage(error instanceof Error ? error.message : '백업 파일을 읽지 못했습니다. 기존 데이터는 변경하지 않았습니다.');
        }
    };

    const restore = () => {
        if (!pendingBackup) return;
        const hasUnsavedLocalData = Object.values(createLocalBackup().data).some((value) => value !== undefined);
        const accepted = window.confirm(`복원 전에 현재 로컬 데이터를 별도 JSON으로 다운로드합니다. 이어서 선택한 백업의 데이터 묶음으로 현재 로컬 저장값을 교체할까요? 백업에 없는 로컬 데이터 묶음은 제거됩니다.${hasUnsavedLocalData ? '' : '\n\n주의: 현재 브라우저에는 백업할 로컬 데이터가 없으므로, 복원 전 자동 백업 파일에는 데이터가 포함되지 않습니다.'}`);
        if (!accepted) return;
        try {
            downloadBackup(createLocalBackup(), `-before-restore-${new Date().toISOString().replace(/[:.]/g, '-')}`);
            restoreLocalBackup(pendingBackup);
            setMessage('복원했습니다. 저장된 거래·예산·정기 데이터를 다시 불러오도록 화면을 새로고침합니다.');
            window.setTimeout(() => window.location.reload(), 700);
        } catch (error) {
            setMessage(error instanceof Error ? error.message : '복원하지 못했습니다. 현재 저장 데이터를 확인해 주세요.');
        }
    };

    return <section className="local-backup-section" aria-labelledby="local-backup-title">
        <div><h3 id="local-backup-title">로컬 데이터 백업</h3><p>현재 브라우저에 저장된 거래·예산·정기 계획을 JSON 파일로 내보내거나 복원합니다. 파일에는 개인 재무 정보가 포함되니 비공개 위치에 보관하세요.</p></div>
        <div className="local-backup-actions">
            <button type="button" className="outline-button" onClick={exportCurrent}>JSON 백업 다운로드</button>
            <button type="button" className="outline-button" onClick={() => fileRef.current?.click()}>백업 파일 선택</button>
            {pendingBackup && <button type="button" className="primary-button" onClick={restore}>선택한 백업 복원</button>}
        </div>
        <input ref={fileRef} className="sr-only" type="file" accept="application/json,.json" aria-label="복원할 JSON 백업 파일" onChange={(event) => void readFile(event)} />
        {message && <p className="local-backup-message" role="status" aria-live="polite">{message}</p>}
    </section>;
}
