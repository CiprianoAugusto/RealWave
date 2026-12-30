#import <Cocoa/Cocoa.h>
#import <math.h>
static NSColor *color(int n){return [NSColor colorWithSRGBRed:(n>>16)/255. green:((n>>8)&255)/255. blue:(n&255)/255. alpha:1];}
static void wave(CGFloat base, CGFloat shift, int paint) {
    NSBezierPath *p=[NSBezierPath bezierPath];p.lineWidth=54;p.lineCapStyle=NSLineCapStyleRound;
    for(int x=218;x<=806;x++){
        double t=(x-218.)/588.;
        NSPoint pt=NSMakePoint(x,base+103*sin((t*2-shift)*M_PI)*sin((.1+.8*t)*M_PI));
        if(x==218)[p moveToPoint:pt];else [p lineToPoint:pt];
    }
    [color(paint) setStroke];[p stroke];
}
int main(int argc, const char **argv){
    @autoreleasepool{
        for(int n=16;n<=1024;n*=2){
            NSBitmapImageRep *bitmap=[[NSBitmapImageRep alloc] initWithBitmapDataPlanes:nil pixelsWide:n pixelsHigh:n bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
            [NSGraphicsContext saveGraphicsState];
            NSGraphicsContext.currentContext=[NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap];
            NSAffineTransform *scale=[NSAffineTransform transform];[scale scaleBy:n/1024.0];[scale concat];
            NSBezierPath *tile=[NSBezierPath bezierPathWithRoundedRect:NSMakeRect(54,54,916,916) xRadius:213 yRadius:213];
            [[[NSGradient alloc] initWithStartingColor:color(0x263d30) endingColor:color(0x0b120f)] drawInBezierPath:tile angle:-60];
            [color(0x415847) setStroke];tile.lineWidth=5;[tile stroke];
            wave(605,0.24,0xc5ee95);wave(416,0.08,0x72cc9b);
            [NSGraphicsContext restoreGraphicsState];
            NSString *file=[NSString stringWithFormat:@"%s/%d.png",argv[1],n];
            if(![[bitmap representationUsingType:NSBitmapImageFileTypePNG properties:@{}] writeToFile:file options:NSDataWritingWithoutOverwriting error:nil])return 1;
        }
    }
    return 0;
}
