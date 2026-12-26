package app.aura.companion;

import java.util.Map;
import java.util.Set;

final class ReminderPlan {
    interface Actions {
        void cancel(String token);
        void register(String token, long at);
    }

    // Positive values are pending. Negative values mark notifications already handled.
    static boolean reconcile(Map<String, ?> saved, Map<String, Long> pending, Set<String> due,
                             boolean restore, Actions actions) {
        boolean complete = true;
        for (Map.Entry<String, ?> entry : saved.entrySet()) {
            String token = entry.getKey();
            if (pending.containsKey(token)) continue;
            long at = (Long) entry.getValue();
            try {
                if (!due.contains(token)) actions.cancel(token);
                else if (restore && at > 0) actions.register(token, at);
            } catch (RuntimeException failure) {
                complete = false;
            }
        }
        for (Map.Entry<String, Long> entry : pending.entrySet()) {
            String token = entry.getKey();
            long at = entry.getValue();
            Long previous = (Long) saved.get(token);
            if (previous != null && (previous == -at || (!restore && previous == at))) continue;
            try {
                actions.register(token, at);
            } catch (RuntimeException failure) {
                complete = false;
            }
        }
        return complete;
    }
}
