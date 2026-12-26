package app.aura.companion;

import java.util.*;

public final class ReminderPlanTest implements ReminderPlan.Actions {
    private final List<String> operations = new ArrayList<>();

    public void register(String token, long at) {
        if (token.equals("broken")) throw new SecurityException();
        operations.add(token + ":" + at);
    }

    public void cancel(String token) {
        operations.add("-" + token);
    }

    private void check(boolean expected, boolean actual, String... events) {
        if (expected != actual || !operations.equals(Arrays.asList(events))) {
            throw new AssertionError("success=" + actual + ", operations=" + operations);
        }
        operations.clear();
    }

    private void run() {
        Map<String, Long> saved = new LinkedHashMap<>();
        saved.put("queued", 100L);
        saved.put("delivered", -90L);
        saved.put("revoked", 110L);
        Map<String, Long> pending = new LinkedHashMap<>();
        pending.put("queued", 100L);
        Set<String> due = Collections.singleton("delivered");

        check(true, ReminderPlan.reconcile(saved, pending, due, true, this), "-revoked", "queued:100");
        saved.remove("revoked");
        check(true, ReminderPlan.reconcile(saved, pending, due, false, this));
        check(true, ReminderPlan.reconcile(saved, Collections.emptyMap(), saved.keySet(), true, this), "queued:100");
        pending.put("delivered", 90L);
        pending.put("broken", 130L);
        pending.put("later", 140L);
        check(false, ReminderPlan.reconcile(saved, pending, due, true, this), "queued:100", "later:140");
        check(true, ReminderPlan.reconcile(saved, Collections.emptyMap(), Collections.emptySet(), false, this),
              "-queued", "-delivered");
        check(true, ReminderPlan.reconcile(saved, Collections.singletonMap("queued", 150L), due, false, this),
              "queued:150");
    }

    public static void main(String[] args) {
        new ReminderPlanTest().run();
        System.out.println("ReminderPlan tests passed");
    }
}
