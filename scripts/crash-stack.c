/*
 * Says where a GJS process was when it died of a signal. `with-crash-stack.sh`
 * builds it and has the loader put it into every process below.
 *
 * Nothing runs before a crash but `watch`, once at the start, and no core file
 * is written: `eu-stack` reads the stacks while the dying process waits for it.
 * After a crash any lock may be held, `malloc`'s too, so until the C stacks are
 * out only what is allowed in a signal handler is called.
 */
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <signal.h>
#include <stdatomic.h>
#include <stdio.h>
#include <string.h>
#include <sys/prctl.h>
#include <sys/wait.h>
#include <unistd.h>

static const int SIGNALS[] = {SIGSEGV, SIGABRT, SIGTRAP, SIGBUS, SIGILL, SIGFPE};
static const unsigned JS_SECONDS = 10;

static atomic_int dying_thread;
static volatile sig_atomic_t dying_of;
static void (*dump_js_stack)(void);

static void say(const char *text) {
  ssize_t written = write(STDERR_FILENO, text, strlen(text));
  (void)written;
}

static void say_number(int number) {
  char digits[12];
  char *at = digits + sizeof digits - 1;
  *at = '\0';
  do *--at = '0' + number % 10;
  while (number /= 10);
  say(at);
}

/* The same death as without all this, so that whoever waits for the process hears the same. */
static void die(void) {
  int signal_number = dying_of;
  sigset_t only;
  signal(signal_number, SIG_DFL);
  sigemptyset(&only);
  sigaddset(&only, signal_number);
  raise(signal_number);
  pthread_sigmask(SIG_UNBLOCK, &only, NULL);
  _exit(128 + signal_number);
}

static void too_long(int signal_number) {
  (void)signal_number;
  say("(the JavaScript stack took too long)\n");
  die();
}

static void say_c_stacks(void) {
  char pid[12];
  char *at = pid + sizeof pid - 1;
  int number = getpid();
  *at = '\0';
  do *--at = '0' + number % 10;
  while (number /= 10);

  /* Ubuntu's kernel lets only a parent look into a process, unless that says who else may. */
  prctl(PR_SET_PTRACER, PR_SET_PTRACER_ANY);
  /* Not `fork`, which waits for the locks of `malloc`. */
  pid_t child = _Fork();
  if (child == 0) {
    char *command[] = {"timeout", "-k", "5", "60", "eu-stack", "-p", at, NULL};
    /* Neither this library again nor a server asked for symbols. */
    char *environment[] = {"PATH=/usr/bin:/bin", "LC_ALL=C", NULL};
    dup2(STDERR_FILENO, STDOUT_FILENO);
    execve("/usr/bin/timeout", command, environment);
    say("(no /usr/bin/timeout)\n");
    _exit(127);
  }
  while (child > 0 && waitpid(child, NULL, 0) < 0 && errno == EINTR) continue;
}

static void on_crash(int signal_number) {
  int thread = gettid();
  int nobody = 0;
  if (!atomic_compare_exchange_strong(&dying_thread, &nobody, thread)) {
    /* It fell over once more while it told of the first time; any other thread waits for the end. */
    if (nobody == thread) die();
    for (;;) pause();
  }
  dying_of = signal_number;

  char name[16] = "";
  prctl(PR_GET_NAME, name);
  say("\n── crash: SIG");
  say(sigabbrev_np(signal_number));
  say(" in thread ");
  say_number(thread);
  say(" (");
  say(name);
  say(") ──\n");
  say_c_stacks();

  say("── JavaScript ──\n");
  if (thread != getpid()) {
    say("(the crash was not in the thread of JavaScript)\n");
  } else if (dump_js_stack) {
    signal(SIGALRM, too_long);
    alarm(JS_SECONDS);
    dump_js_stack();
  }
  say("── end of crash ──\n");
  die();
}

__attribute__((constructor)) static void watch(void) {
  if (strncmp(program_invocation_short_name, "gjs", 3) != 0) return;
  dump_js_stack = (void (*)(void))dlsym(RTLD_DEFAULT, "gjs_dumpstack");
  struct sigaction action = {.sa_handler = on_crash};
  sigemptyset(&action.sa_mask);
  for (size_t i = 0; i < sizeof SIGNALS / sizeof *SIGNALS; i++) sigaction(SIGNALS[i], &action, NULL);
}
