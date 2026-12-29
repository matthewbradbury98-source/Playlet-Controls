#!/usr/bin/perl
# One request per invocation. No configuration, commands or network destinations
# supplied by the caller. Handles DIAL discovery and a single fixed iCloud export.
use strict;
use warnings;
use IO::Socket::INET;
use IO::Select;
use JSON::PP qw(encode_json decode_json);
use Socket qw(IPPROTO_IP IP_MULTICAST_TTL sockaddr_in inet_aton inet_ntoa);
use Time::HiRes qw(time);
my $target='__ROKU_IP__';
my $can_sync='__SYNC_SWITCH__' eq 'enabled';
my $service='urn:dial-multiscreen-org:service:dial:1';
my $origin='chrome-extension://__EXTENSION_ID__/';
sub getbytes {
  my ($size)=@_;
  my $buf='';
  while(length($buf)<$size){
    my $n=read(STDIN,$buf,$size-length($buf),length($buf));
    die "eof" unless $n;
  }
  return $buf;
}
sub identify {
  my ($msg,$sender,$target)=@_;
  return unless $sender eq $target && $msg =~ m{^HTTP/1\.1 200 }i;
  return unless $msg =~ /^SERVER:\s*Playlet Dial Server\b/im;
  return unless $msg =~ /^ST:\s*\Q$service\E\s*$/im;
  return unless $msg =~ m{^LOCATION:\s*http://\Q$target\E:8888/dial/([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})/device-description\.xml\s*$}im;
  my $id=$1;
  return $id if $msg =~ /^USN:\s*uuid:\Q$id\E::\Q$service\E\s*$/im;
  return;
}
sub discover {
  my $s=IO::Socket::INET->new(Proto=>'udp',LocalAddr=>'0.0.0.0',LocalPort=>0) or return {error=>'socket'};
  my $r=IO::Select->new($s);
  my $packet="M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: \"ssdp:discover\"\r\nMX: 1\r\nST: $service\r\n\r\n";
  # Some Roku versions share the DIAL port and require normal link-local multicast.
  for my $host ($target,'239.255.255.250','239.255.255.250'){
    if ($host ne $target) {
      next unless setsockopt($s,IPPROTO_IP,IP_MULTICAST_TTL,pack('C',1));
    }
    next unless send($s,$packet,0,sockaddr_in(1900,inet_aton($host)));
    my $until=time()+($host eq $target?0.65:1.45);
    while((my $left=$until-time())>0) {
      last unless $r->can_read($left);
      my $peer=recv($s,my $msg,2048,0);
      next unless $peer;
      my ($port,$addr)=sockaddr_in($peer);
      my $id=identify($msg,inet_ntoa($addr),$target);
      return {id=>$id} if $id;
    }
  }
  return {error=>'no-playlet'};
}
# Update one existing Shortcuts export. No caller-supplied file paths, network
# targets, filenames, URLs, playlist titles, cookies or arbitrary file contents.
# Shortcuts owns the text file in iCloud. It receives only validated newline
# separated IDs, or the literal read request. Never launch a shell.
use File::Temp qw(tempdir);
sub shortcut_transfer {
  my ($payload)=@_;
  my $shortcut='Playlet Controls Song List';
  my $dir=tempdir('playlet-mix-XXXXXXXX',TMPDIR=>1,CLEANUP=>1);
  my ($input,$output)=("$dir/IDs.txt","$dir/Result.txt");
  open(my $fh,'>',$input) or die "input";
  print $fh $payload or die "write";close($fh) or die "close";
  my $pid=fork();die "start" unless defined $pid;
  if($pid==0){
    open(STDIN,'<','/dev/null') or exit 1;
    open(STDOUT,'>','/dev/null') or exit 1;
    open(STDERR,'>','/dev/null') or exit 1;
    exec {'/usr/bin/shortcuts'} '/usr/bin/shortcuts','run',$shortcut,'--input-path',$input,'--output-path',$output,'--output-type','public.plain-text';
    exit 1;
  }
  waitpid($pid,0);
  die "shortcut" if $?!=0||!-f $output||-l $output||-s $output>4096;
  open(my $verify,'<',$output) or die "read";
  my $result=do{local $/; <$verify>};
  $result =~ s/\r\n/\n/g;$result =~ s/\n\z//;
  return $result;
}
sub sync_shortcuts {
  my ($ids,$run)=@_;
  return {error=>'invalid'} unless ref($ids) eq 'ARRAY' && @$ids>=3 && @$ids<=150;
  my %seen;
  for my $id (@$ids){
    return {error=>'invalid'} if ref($id) || !defined($id) || $id !~ /\A[A-Za-z0-9_-]{11}\z/ || $seen{$id}++;
  }
  my $old=$run->('Read');
  return {error=>'conflict'} if !defined($old)||$old!~/\A[a-zA-Z0-9_-]{11}(?:\n[a-zA-Z0-9_-]{11}){0,149}\z/;
  my @previous=split(/\n/,$old);
  return {error=>'partial'} if @$ids*2 < @previous;
  my $same=join("\n",sort @previous) eq join("\n",sort @$ids);
  return {ok=>JSON::PP::true,changed=>JSON::PP::false,count=>scalar @$ids} if $same;
  my $value=join("\n",@$ids);
  my $check=$run->($value);
  return {error=>'verify'} unless defined $check && $check eq $value;
  return {ok=>JSON::PP::true,changed=>JSON::PP::true,count=>scalar @$ids};
}
sub handle {
  my ($m)=@_;
  if(ref($m) eq 'HASH'){
    if(keys(%$m)==2 && ($m->{action}//'') eq 'discover'){
      return {error=>'device'} unless defined($m->{address}) && $m->{address} eq $target && $target =~ /^\d+\./;
      return discover();
    }
    if(keys(%$m)==2 && ($m->{action}//'') eq 'syncMix' && exists $m->{ids}){
      return {error=>'disabled'} unless $can_sync;
      return eval { sync_shortcuts($m->{ids},\&shortcut_transfer) } || {error=>'access'};
    }
  }
  return {error=>'unsupported'};
}
sub main {
  exit 1 unless $origin =~ m{\Achrome-extension://[a-p]{32}/\z} && ($ARGV[0]//'') eq $origin;
  binmode STDIN; binmode STDOUT;
  alarm 9;
  my $len=unpack('L',getbytes(4));
  exit 1 unless $len>0 && $len<=4096;
  my $m=decode_json(getbytes($len));
  alarm 60 if ref($m) eq "HASH" && ($m->{action}//"") eq "syncMix";
  my $json=encode_json(handle($m));
  print pack('L',length($json)),$json;
}
main() unless caller;
1;
