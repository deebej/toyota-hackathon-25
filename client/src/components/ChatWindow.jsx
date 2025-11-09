import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';

function ChatBubble({ role, content }) {
  const isUser = role === 'user';
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className={`max-w-[80%] p-3 rounded-2xl mb-2 ${isUser ? 'bg-toyotaRed text-white ml-auto' : 'bg-toyotaLightGray text-black'}`}
    >
      {content}
    </motion.div>
  );
}

function TypingBubble() {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="max-w-[80%] p-3 rounded-2xl mb-2 bg-toyotaLightGray text-black"
    >
      <div className="flex items-center gap-1">
        <span className="inline-block w-2 h-2 bg-gray-500 rounded-full animate-bounce" style={{ animationDelay: '0s' }} />
        <span className="inline-block w-2 h-2 bg-gray-500 rounded-full animate-bounce" style={{ animationDelay: '0.1s' }} />
        <span className="inline-block w-2 h-2 bg-gray-500 rounded-full animate-bounce" style={{ animationDelay: '0.2s' }} />
      </div>
    </motion.div>
  );
}

function ChatWindow({ messages, isTyping }) {
  const containerRef = useRef(null);

  useEffect(() => {
    const el = containerRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, isTyping]);

  return (
    <div ref={containerRef} className="h-80 overflow-y-auto pr-2">
      {messages.map((m, idx) => (
        <ChatBubble key={idx} role={m.role} content={m.content} />
      ))}
      {isTyping && <TypingBubble />}
    </div>
  );
}

export default ChatWindow;
