// Mac Remote's Bluetooth switch. install.sh compiles this into "Mac Remote.app" so that macOS can
// ask "Mac Remote would like to use Bluetooth" and list it under Privacy & Security > Bluetooth.
// A script started at login (python3) has no such entry, so macOS ignores its switch requests.
//
// Usage: mac-remote-bluetooth ask|on|off RESULT_FILE
// Writes "<1|0> <allowed|denied|unanswered>" to RESULT_FILE: the Bluetooth state and the access.
#import <Foundation/Foundation.h>
#import <CoreBluetooth/CoreBluetooth.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

int IOBluetoothPreferenceGetControllerPowerState(void);
void IOBluetoothPreferenceSetControllerPowerState(int state);

static CBCentralManager *manager;

static void spin(double seconds) {
    if (CFRunLoopRunInMode(kCFRunLoopDefaultMode, seconds, false) == kCFRunLoopRunFinished) {
        usleep((useconds_t)(seconds * 1000000));
    }
}

// 0 not asked yet, 1 restricted, 2 denied, 3 allowed
static long access_state(void) {
    if (@available(macOS 10.15, *)) {
        return (long)[CBManager authorization];
    }
    return 3;
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        const char *mode = argc > 1 ? argv[1] : "ask";
        const char *path = argc > 2 ? argv[2] : NULL;

        if (access_state() == 0) {
            // Creating a manager is what makes macOS show its "would like to use Bluetooth" window.
            manager = [[CBCentralManager alloc] initWithDelegate:nil
                                                           queue:nil
                                                         options:@{CBCentralManagerOptionShowPowerAlertKey: @NO}];
            for (int i = 0; i < 300 && access_state() == 0; i++) {
                spin(0.2);
            }
        }

        int want = -1;
        if (strcmp(mode, "on") == 0) want = 1;
        if (strcmp(mode, "off") == 0) want = 0;
        if (want >= 0) {
            IOBluetoothPreferenceSetControllerPowerState(want);
            spin(0.3);
            for (int i = 0; i < 40 && IOBluetoothPreferenceGetControllerPowerState() != want; i++) {
                spin(0.1);
            }
        }

        long access = access_state();
        const char *word = access == 3 ? "allowed" : (access == 0 ? "unanswered" : "denied");
        int state = IOBluetoothPreferenceGetControllerPowerState() ? 1 : 0;
        FILE *out = path ? fopen(path, "w") : stdout;
        if (out) {
            fprintf(out, "%d %s\n", state, word);
            if (path) fclose(out);
        }
    }
    return 0;
}
