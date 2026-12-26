import React, { useState } from 'react';
import { Download, Upload, Copy, Share2 } from 'lucide-react';
import { parseBackup, serialize, type Snapshot } from '../services/studyStorage';
import { type Plan } from '../services/pocketStudy';

export function Backup({
  plan,
  connected,
  onRestore,
}: {
  plan: Plan;
  connected: boolean;
  onRestore: (data: Snapshot) => Promise<void>;
}) {
  const [saving, setSaving] = useState(false);
  const [input, setInput] = useState('');
  const [note, setNote] = useState('');
  const [pending, setPending] = useState<ReturnType<typeof parseBackup> | null>(null);

  async function exportData(action: 'file' | 'copy' | 'share') {
    try {
      const text = serialize(plan);
      if (action === 'copy') {
        await navigator.clipboard.writeText(text);
        setNote('已复制学习记录');
        return;
      }
      const file = new File([text], 'wayword-' + new Date().toISOString().slice(0, 10) + '.json', {
        type: 'application/json',
      });
      if (action === 'share' && navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file] });
        return;
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
      setNote('已请求下载备份，请检查下载目录。');
    } catch (err) {
      if (err.name !== 'AbortError') setNote('导出未成功，请换一种方式重试。');
    }
  }
  function preview(text: string) {
    setPending(null);
    try {
      setPending(parseBackup(text));
      setNote('');
    } catch {
      setNote('备份不完整或格式错误。原记录未改动。');
    }
  }
  async function restore() {
    if (!pending || saving) return;
    setSaving(true);
    try {
      await onRestore(pending);
      setPending(null);
      setInput('');
      setNote('恢复成功');
    } catch (e) {
      setNote('恢复失败。' + e.message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="backup">
      <div className="panel">
        <h2>备份学习记录</h2>
        <p className="notes">
          {connected ? '备份当前登录账号的本机进度。' : '词本、收藏、学习历史和未完成的组保存在本浏览器。'}
          清理数据或换机前请导出备份。
        </p>
        <button className="primary" onClick={() => exportData('file')}>
          <Download size={19} />
          下载备份
        </button>
        <div className="controls" style={{ marginTop: 12 }}>
          <button className="plain" onClick={() => exportData('copy')}>
            <Copy size={16} /> 复制文本
          </button>
          {navigator.share && (
            <button className="plain" onClick={() => exportData('share')}>
              <Share2 size={16} /> 分享文件
            </button>
          )}
        </div>
      </div>
      <div className="panel">
        <h2>从备份恢复</h2>
        <p className="notes">支持新版和旧版 JSON。旧版文件只包含词表和当天统计。</p>
        <input
          type="file"
          className="field"
          aria-label="选择备份文件"
          accept=".json,application/json"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            setPending(null);
            if (file)
              try {
                preview(await file.text());
              } catch {
                setNote('读取失败');
              }
          }}
        />
        <textarea
          aria-label="粘贴备份文本"
          placeholder="或在这里粘贴备份文本"
          rows={3}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setPending(null);
          }}
        />
        <button className="plain" disabled={!input.trim()} onClick={() => preview(input)}>
          <Upload size={17} /> 预览文本
        </button>
        {pending && (
          <>
            <p className="notes">
              将用备份中的 {Object.keys(pending.plan.records).length} 个词、
              {Object.keys(pending.plan.days).length} 天记录覆盖
              {connected ? '此账号的云端与本机进度，其他设备也会更新' : '本机当前学习数据'}。请先备份。
            </p>
            <div className="controls">
              <button className="plain" disabled={saving} onClick={() => setPending(null)}>
                取消
              </button>
              <button className="primary" disabled={saving} onClick={restore}>
                确认覆盖
              </button>
            </div>
          </>
        )}
      </div>
      {note && (
        <p role="status" className="notes">
          {note}
        </p>
      )}
    </section>
  );
}
