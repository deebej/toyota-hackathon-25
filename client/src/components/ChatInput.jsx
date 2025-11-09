import { useState } from 'react';

function ChatInput({ onSend }) {
  const [text, setText] = useState('');

  const handleSend = () => {
    onSend(text);
    setText('');
  };

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="fixed bottom-6 left-0 right-0 px-4">
      <div className="container mx-auto max-w-4xl bg-white rounded-2xl shadow-sm flex items-center p-2">
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Tell me what you need (e.g., 'SUV under $40k, prefer hybrid')"
          className="flex-1 p-2 rounded-xl border mr-2 resize-none h-12"
        />
        <button
          onClick={handleSend}
          className="bg-toyotaRed hover:bg-red-700 text-white px-4 py-2 rounded-xl"
        >
          Send
        </button>
      </div>
    </div>
  );
}

export default ChatInput;