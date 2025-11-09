import { motion } from 'framer-motion';

function Loader() {
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="mt-2 text-sm text-gray-600"
    >
      Toyota AI is thinking…
    </motion.div>
  );
}

export default Loader;