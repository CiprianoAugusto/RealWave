#import <Cocoa/Cocoa.h>

static NSString *launcher(void) {
    return [NSBundle.mainBundle.resourcePath stringByAppendingPathComponent:@"App/Start RealWave.command"];
}
static NSDictionary *runManager(NSString *action) {
    NSTask *task=[NSTask new];
    task.launchPath=@"/bin/zsh";
    task.arguments=@[launcher(),@"--manager"];
    NSMutableDictionary *env=[NSProcessInfo.processInfo.environment mutableCopy];
    env[@"REALWAVE_ACTION"]=action;
    env[@"RW_LOCALE"]=NSLocale.preferredLanguages.firstObject ?: @"en";
    env[@"PATH"]=@"/usr/bin:/bin:/usr/sbin:/sbin";
    task.environment=env;
    NSPipe *pipe=[NSPipe pipe];
    task.standardOutput=pipe;task.standardError=pipe;
    if(![task launchAndReturnError:nil])return nil;
    NSData *data=[pipe.fileHandleForReading readDataToEndOfFile];
    [task waitUntilExit];
    NSString *log=[[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    for(NSString *line in [log componentsSeparatedByString:@"\n"].reverseObjectEnumerator)
        if([line hasPrefix:@"RWUI "])return [NSJSONSerialization JSONObjectWithData:[[line substringFromIndex:5] dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
    return nil;
}
static NSColor *rgb(int n){return [NSColor colorWithSRGBRed:(n>>16)/255. green:((n>>8)&255)/255. blue:(n&255)/255. alpha:1];}
static NSTextField *label(NSView *parent,NSRect frame,NSString *value,int size,CGFloat weight,int color){
    NSTextField *v=[NSTextField wrappingLabelWithString:value];v.frame=frame;v.textColor=rgb(color);
    v.font=[NSFont systemFontOfSize:size weight:weight];v.selectable=NO;
    [parent addSubview:v];return v;
}
@interface RWButton : NSButton
@property BOOL primary;
@end
@implementation RWButton
-(void)drawRect:(NSRect)rect{
    NSRect area=NSInsetRect(self.bounds,1,1);
    NSColor *bg=self.primary?rgb(0xc5ee95):rgb(0x223029);
    if(self.highlighted)bg=rgb(0x73955c);
    if(!self.enabled)bg=rgb(0x1b251f);
    [bg setFill];[[NSBezierPath bezierPathWithRoundedRect:area xRadius:9 yRadius:9]fill];
    NSDictionary *attrs=@{NSFontAttributeName:[NSFont systemFontOfSize:14 weight:NSFontWeightMedium],NSForegroundColorAttributeName:!self.enabled?rgb(0x89948a):self.primary?rgb(0x111a13):rgb(0xf0f6ed)};
    NSSize size=[self.title sizeWithAttributes:attrs];
    [self.title drawAtPoint:NSMakePoint((NSWidth(area)-size.width)/2,(NSHeight(area)-size.height)/2) withAttributes:attrs];
}
@end
@interface Manager : NSObject<NSApplicationDelegate,NSWindowDelegate>
@property(strong) NSWindow *window;
@property(strong) NSTextField *heading,*descriptionLabel,*version,*caption,*language,*info;
@property(strong) NSPopUpButton *choice;
@property(strong) NSProgressIndicator *progress;
@property(strong) NSMutableArray<RWButton *> *buttons;
@property(strong) NSDictionary *state;
@property BOOL busy,pt;
@end
@implementation Manager
-(BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)sender{return YES;}
-(BOOL)windowShouldClose:(NSWindow *)sender{return !self.busy;}
-(NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)sender{return self.busy?NSTerminateCancel:NSTerminateNow;}
-(NSString *)tr:(NSString *)en pt:(NSString *)pt{return self.pt?pt:en;}
-(BOOL)confirm:(NSString *)title body:(NSString *)body{
    NSAlert *a=[NSAlert new];a.messageText=title;a.informativeText=body;
    [a addButtonWithTitle:[self tr:@"Continue" pt:@"Continuar"]];[a addButtonWithTitle:[self tr:@"Cancel" pt:@"Cancelar"]];
    return [a runModal]==NSAlertFirstButtonReturn;
}
-(void)applicationDidFinishLaunching:(NSNotification *)n{
    self.pt=[NSLocale.preferredLanguages.firstObject hasPrefix:@"pt"];
    NSApp.appearance=[NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];
    NSMenu *bar=[NSMenu new];NSMenuItem *app=[bar addItemWithTitle:@"RealWave" action:nil keyEquivalent:@""];
    app.submenu=[NSMenu new];[app.submenu addItemWithTitle:[self tr:@"Quit RealWave" pt:@"Encerrar RealWave"] action:@selector(terminate:) keyEquivalent:@"q"];NSApp.mainMenu=bar;
    [NSApp activateIgnoringOtherApps:YES];
    NSString *path=NSBundle.mainBundle.bundlePath;
    if(!([path hasPrefix:@"/Applications/"]||[path hasPrefix:[NSHomeDirectory() stringByAppendingString:@"/Applications/"]])){
        NSAlert *a=[NSAlert new];a.messageText=[self tr:@"Move RealWave to Applications" pt:@"Mova o RealWave para Aplicativos"];
        a.informativeText=[self tr:@"Drag RealWave into Applications, then open it there." pt:@"Arraste o RealWave para Aplicativos e abra o app por lá."];
        [a runModal];[NSApp terminate:nil];return;
    }
    self.window=[[NSWindow alloc]initWithContentRect:NSMakeRect(0,0,556,504) styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable|NSWindowStyleMaskMiniaturizable|NSWindowStyleMaskFullSizeContentView backing:NSBackingStoreBuffered defer:NO];
    self.window.delegate=self;self.window.title=@"RealWave";self.window.titleVisibility=NSWindowTitleHidden;
    self.window.titlebarAppearsTransparent=YES;self.window.backgroundColor=rgb(0x101712);self.window.releasedWhenClosed=NO;
    NSView *v=self.window.contentView;
    NSImageView *icon=[NSImageView imageViewWithImage:NSApp.applicationIconImage];icon.frame=NSMakeRect(26,404,62,62);[v addSubview:icon];
    label(v,NSMakeRect(95,416,245,38),@"RealWave",28,NSFontWeightSemibold,0xf2f9ed);
    self.version=label(v,NSMakeRect(335,417,187,26),[NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"],13,NSFontWeightMedium,0xbed5b1);
    self.version.alignment=NSTextAlignmentRight;
    NSView *panel=[[NSView alloc]initWithFrame:NSMakeRect(32,252,492,137)];panel.wantsLayer=YES;panel.layer.backgroundColor=rgb(0x1a261e).CGColor;panel.layer.cornerRadius=14;[v addSubview:panel];
    self.caption=label(panel,NSMakeRect(20,99,452,20),@"SPOTIFY DESKTOP",12,NSFontWeightMedium,0xc5ee95);
    self.heading=label(panel,NSMakeRect(20,66,452,32),@"",21,NSFontWeightSemibold,0xf2f8f0);
    self.descriptionLabel=label(panel,NSMakeRect(20,6,452,59),@"",14,NSFontWeightRegular,0xc6d2c5);
    self.progress=[[NSProgressIndicator alloc]initWithFrame:NSMakeRect(46,241,464,5)];self.progress.indeterminate=YES;self.progress.displayedWhenStopped=NO;[v addSubview:self.progress];
    self.buttons=[NSMutableArray array];
    for(int i=0;i<6;i++){
        RWButton *button=[[RWButton alloc]initWithFrame:i==0?NSMakeRect(31,186,494,50):NSMakeRect(31+252*((i-1)%2),135-46*((i-1)/2),242,42)];
        button.bordered=NO;button.tag=i;button.target=self;button.action=@selector(click:);button.primary=i==0;
        if(i==5)button.frame=NSMakeRect(284,23,241,40);
        [self.buttons addObject:button];[v addSubview:button];
    }
    self.language=label(v,NSMakeRect(32,29,72,23),@"",13,NSFontWeightMedium,0xd0dccf);
    self.choice=[[NSPopUpButton alloc]initWithFrame:NSMakeRect(105,25,166,31) pullsDown:NO];self.choice.target=self;self.choice.action=@selector(languageChanged:);[v addSubview:self.choice];
    [self.window center];[self.window makeKeyAndOrderFront:nil];[self work:@"status"];
}
-(void)languageChanged:(NSPopUpButton *)sender{[self work:[@"lang-" stringByAppendingString:@[@"auto",@"pt",@"en"][sender.indexOfSelectedItem]]];}
-(void)click:(NSButton *)sender{
    if(self.busy)return;
    NSInteger i=sender.tag;
    if(i==4){
        if([self confirm:sender.title body:[self tr:@"Open a GitHub draft with system and app versions and the diagnostic code? Review it before publishing. No account, files or listening history are included." pt:@"Abrir um rascunho no GitHub com as versões do sistema e do app e o código de diagnóstico? Revise antes de publicar. Não inclui conta, arquivos ou histórico musical."]]){
            NSString *url=self.state[@"report"]?:@"https://github.com/CiprianoAugusto/RealWave/issues/new";
            if([url hasPrefix:@"https://github.com/CiprianoAugusto/RealWave/issues/new"])[NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:url]];
        }return;
    }
    if(i==3||i==5||i==2||(!i&&[self.state[@"action"] isEqual:@"launch"]&&![self.state[@"installed"] boolValue]&&![self.state[@"legacy"] boolValue])){
        NSString *detail=i==5?[self tr:@"Quit Spotify first. Its original interface will be restored and RealWave will move to Trash. Your library and settings will stay on this Mac." pt:@"Encerre o Spotify. A interface original será restaurada e o RealWave irá para a Lixeira. Sua biblioteca e preferências permanecerão no Mac."]:[self tr:@"Quit Spotify before changing its interface. A matching original backup will be preserved." pt:@"Encerre o Spotify antes de alterar a interface. A cópia original correspondente será preservada."];
        if(![self confirm:sender.title body:detail])return;
    }
    [self work:@[self.state[@"action"]?:@"status",@"updates",@"repair",@"restore",@"report",@"uninstall"][i]];
}
-(void)work:(NSString *)command{
    self.busy=YES;self.choice.enabled=NO;
    for(NSButton *b in self.buttons)b.enabled=NO;
    self.heading.stringValue=[self tr:@"Checking RealWave…" pt:@"Verificando o RealWave…"];
    self.descriptionLabel.stringValue=[self tr:@"Preparing local components. The first run needs internet access." pt:@"Preparando os componentes locais. A primeira abertura requer acesso à internet."];
    [self.progress startAnimation:nil];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0),^{
        NSDictionary *d=runManager(command);
        dispatch_async(dispatch_get_main_queue(),^{[self display:d];});
    });
}
-(void)display:(NSDictionary *)d{
    self.busy=NO;[self.progress stopAnimation:nil];self.state=d;
    if(d)self.pt=[d[@"pt"] boolValue];
    self.caption.stringValue=[@"SPOTIFY DESKTOP   ·   " stringByAppendingString:d[@"spotify"]?:@"—"];
    self.heading.stringValue=d[@"heading"]?:[self tr:@"Setup interrupted" pt:@"Instalação interrompida"];
    self.caption.textColor=rgb(!d||d[@"error"]||[d[@"warning"] boolValue]||[d[@"blocked"] boolValue]?0xffce83:0xc5ee95);
    self.descriptionLabel.stringValue=d[@"message"]?:[self tr:@"Check your internet connection and retry. The private runtime could not start." pt:@"Verifique a conexão e tente novamente. Não foi possível iniciar o componente local."];
    NSArray *names=self.pt?@[@"Tentar novamente",@"Verificar atualizações",@"Reparar instalação",@"Restaurar Spotify",@"Relatar problema",@"Desinstalar RealWave"]:@[@"Try again",@"Check for updates",@"Repair installation",@"Restore Spotify",@"Report a problem",@"Uninstall RealWave"];
    for(int i=0;i<6;i++){RWButton *b=self.buttons[i];b.title=(i==0&&d)?d[@"primary"]:names[i];b.enabled=(i==0||i==4||!!d);[b setNeedsDisplay:YES];}
    self.buttons[2].enabled=[d[@"repair"] boolValue];self.buttons[3].enabled=[d[@"restore"] boolValue];
    self.language.stringValue=[self tr:@"Language" pt:@"Idioma"];self.choice.enabled=!!d;[self.choice removeAllItems];
    [self.choice addItemsWithTitles:@[[self tr:@"Automatic" pt:@"Automático"],@"Português (Brasil)",@"English"]];
    [self.choice selectItemAtIndex:[d[@"preference"] isEqual:@"pt"]?1:[d[@"preference"] isEqual:@"en"]?2:0];
    NSString *url=d[@"url"];
    if([url hasPrefix:@"https://github.com/CiprianoAugusto/RealWave/releases/"]&&[self confirm:d[@"heading"] body:d[@"message"]])[NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:url]];
    if([d[@"removed"] boolValue]){
        NSError *error=nil;
        if([NSFileManager.defaultManager trashItemAtURL:NSBundle.mainBundle.bundleURL resultingItemURL:nil error:&error])[NSApp terminate:nil];
        else self.descriptionLabel.stringValue=error.localizedDescription;
    }
}
@end
int main(int argc,const char **argv){
 @autoreleasepool{
    if(argc==2&&!strcmp(argv[1],"--check")){
        NSDictionary *d=runManager(@"status");
        if(!d)return 1;
        printf("RealWave %s - %s\n",[d[@"version"] UTF8String],[d[@"status"] UTF8String]);return 0;
    }
    NSApplication *app=NSApplication.sharedApplication;
    Manager *delegate=[Manager new];app.delegate=delegate;
    [app setActivationPolicy:NSApplicationActivationPolicyRegular];[app run];
 }
 return 0;
}
