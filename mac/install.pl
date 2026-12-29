#!/usr/bin/perl
use strict;
use warnings;
use FindBin;
use File::Path qw(make_path);
use JSON::PP;
use Fcntl qw(O_CREAT O_WRONLY O_EXCL);
# Install for the current macOS user only. Do not change other native hosts.
my ($id,$ip,$flag)=@ARGV;
die "Usage: perl mac/install.pl EXTENSION_ID ROKU_IP [--sync]\n"
  unless @ARGV>=2 && @ARGV<=3 && $id =~ /\A[a-p]{32}\z/ && (!defined $flag||$flag eq '--sync');
my @parts=split(/\./,$ip,-1);
die "Use a private IPv4 address.\n" unless @parts==4 &&
  !grep({!/\A(?:0|[1-9][0-9]{0,2})\z/||$_>255} @parts) &&
  ($parts[0]==10 || ($parts[0]==172&&$parts[1]>=16&&$parts[1]<=31)||($parts[0]==192&&$parts[1]==168));
die "Use your own Mac account.\n" unless $ENV{HOME} && $ENV{HOME}=~m{\A/} && $>!=0;
my $root="$ENV{HOME}/Library/Application Support";
my $name='org.playletcontrols.companion';
my $bin="$root/Playlet Controls/companion";
my @paths=map{"$root/$_/NativeMessagingHosts/$name.json"}('BraveSoftware/Brave-Browser','Google/Chrome');
for my $path ($bin,@paths){
  die "Already exists. Follow the removal instructions before reconfiguring.\n" if -e $path||-l $path;
}
open my $in,'<',"$FindBin::Bin/companion.pl" or die "Missing companion.pl\n";
my $code=do{local $/;<$in>};
close $in;
my $sync=$flag?'enabled':'disabled';
$code=~s/__ROKU_IP__/$ip/g;
$code=~s/__EXTENSION_ID__/$id/g;
$code=~s/__SYNC_SWITCH__/$sync/g;
my $metadata=JSON::PP->new->pretty->encode({name=>$name,description=>'Playlet Controls optional companion',path=>$bin,
  type=>'stdio',allowed_origins=>["chrome-extension://$id/"]});
umask 0077;
my @created;
sub install_file {
  my ($path,$data,$mode)=@_;
  (my $dir=$path)=~s{/[^/]+$}{};
  make_path($dir,{mode=>0700});
  sysopen(my $out,$path,O_WRONLY|O_CREAT|O_EXCL,$mode) or die "Could not create companion file.\n";
  push @created,$path;
  print $out $data or die "Write failed.\n";
  close $out or die "Close failed.\n";
}
eval {
  install_file($bin,$code,0700);
  install_file($_,$metadata,0600) for @paths;
};
if(my $err=$@){unlink @created;die $err}
print "Installed the optional companion for one extension. Music sync $sync.\n";
